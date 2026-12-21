import { expect, test } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface EmptyIdWindow extends Window {
  __api: {
    setGridOption(key: string, value: unknown): void;
    getColumn(key: string): { getColId?(): string; getId?(): string } | null;
    getColumnDef(key: string): { headerName?: string } | null | undefined;
    setColumnWidths(entries: Array<{ key: string; newWidth: number }>): void;
    getColumnState(): Array<{ colId: string; width?: number }>;
    showColumnMenu(key: string): void;
    hidePopupMenu?(): void;
    getDisplayNameForColumn(key: unknown, location?: string): string;
    findGetTotalMatches?(): number;
    autoSizeColumns(keys: unknown[], skipHeader?: boolean): void;
    startBatchEdit?(): void;
    startEditingCell(target: { rowIndex: number; colKey: string }): void;
    stopEditing?(cancel?: boolean): void;
    commitBatchEdit?(): void;
  };
}

interface BatchWindow extends EmptyIdWindow {
  __batchReady?: boolean;
  __rows: Array<Record<string, unknown>>;
}

const defs = [
  { colId: '', field: 'name', headerName: 'Empty' },
  { colId: 'city', field: 'city', headerName: 'City' },
];

test('M7 round-53 empty string ids remain valid API lookup and width targets', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    const result = await page.evaluate(async columns => {
      const api = (window as unknown as EmptyIdWindow).__api;
      api.setGridOption('columnDefs', columns);
      await new Promise(resolve => setTimeout(resolve, 160));
      const column = api.getColumn('');
      const lookup = {
        columnId: column?.getColId?.() ?? column?.getId?.() ?? null,
        defHeader: api.getColumnDef('')?.headerName ?? null,
        stringDisplayName: api.getDisplayNameForColumn(''),
        objectDisplayName: api.getDisplayNameForColumn(column),
      };
      api.setColumnWidths([{ key: '', newWidth: 222 }]);
      await new Promise(resolve => setTimeout(resolve, 180));
      return {
        lookup,
        width: api.getColumnState().find(entry => entry.colId === '')?.width ?? null,
      };
    }, defs);
    expect(result.lookup, side).toEqual({
      columnId: '', defHeader: 'Empty', stringDisplayName: '', objectDisplayName: 'Empty',
    });
    expect(result.width, side).toBe(222);
  }
});

test('M7 round-53 empty string ids open the column menu', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    await page.evaluate(async columns => {
      const api = (window as unknown as EmptyIdWindow).__api;
      api.setGridOption('columnDefs', columns);
      await new Promise(resolve => setTimeout(resolve, 160));
      api.showColumnMenu('');
      await new Promise(resolve => setTimeout(resolve, 180));
    }, defs);
    const visibleMenus = await page.evaluate(() => [
      ...document.querySelectorAll('.ag-menu, [role="menu"]'),
    ].filter(element => element.getBoundingClientRect().width > 0).length);
    expect(visibleMenus, side).toBe(1);
    await page.evaluate(() => (window as unknown as EmptyIdWindow).__api.hidePopupMenu?.());
  }
});

test('M7 round-53 empty field is fieldless for cell text and find', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as EmptyIdWindow).__api;
      api.setGridOption('rowData', [{ id: 'r1', name: 'Ada', city: 'London', '': 'Blank' }]);
      api.setGridOption('columnDefs', [
        { colId: '', field: 'name', headerName: 'Empty' },
        { field: '', headerName: 'Fieldless' },
        { field: 'city', headerName: 'City' },
      ]);
      await new Promise(resolve => setTimeout(resolve, 180));
      const cells = [...document.querySelectorAll(
        '[data-og-col-id]:not(.og-header-cell), .ag-cell[col-id]',
      )].map(element => ({
        colId: element.getAttribute('data-og-col-id') ?? element.getAttribute('col-id'),
        text: (element.textContent ?? '').trim(),
      }));
      api.setGridOption('findSearchValue', 'Blank');
      await new Promise(resolve => setTimeout(resolve, 140));
      return {
        fieldlessText: cells.filter(cell => cell.colId === '_1').at(-1)?.text ?? null,
        findTotal: api.findGetTotalMatches?.() ?? null,
      };
    });
    expect(result, side).toEqual({ fieldlessText: '', findTotal: 0 });
  }
});

test('M7 round-53 empty field batch editing never writes the empty row key', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await page.goto('about:blank');
    await page.goto(side === 'reference' ? '/reference/batch-edit.html' : '/opengrid/#/batch-edit');
    await page.waitForFunction(() => Boolean((window as unknown as BatchWindow).__batchReady));
    await page.waitForTimeout(150);
    const value = await page.evaluate(async () => {
      const target = window as unknown as BatchWindow;
      const api = target.__api;
      target.__rows = [{ id: 'r1', '': 'Blank0', name: 'Ada', city: 'London' }];
      api.setGridOption('rowData', target.__rows);
      api.setGridOption('columnDefs', [
        { colId: '', field: 'name', headerName: 'EmptyId', editable: true },
        { field: '', headerName: 'EmptyField', editable: true },
      ]);
      await new Promise(resolve => setTimeout(resolve, 180));
      api.startBatchEdit?.();
      api.startEditingCell({ rowIndex: 0, colKey: '_1' });
      await new Promise(resolve => setTimeout(resolve, 140));
      const input = document.querySelector<HTMLInputElement>(
        '.ag-cell-inline-editing input, [data-og-col-id="_1"] input, input.ag-input-field-input',
      );
      const initial = input?.value ?? null;
      if (input) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(input, 'BlankEdited');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      api.stopEditing?.(false);
      api.commitBatchEdit?.();
      await new Promise(resolve => setTimeout(resolve, 160));
      return { initial, rowBlank: target.__rows[0]?.[''] };
    });
    expect(value, side).toEqual({ initial: '', rowBlank: 'Blank0' });
  }
});

test('M7 round-53 string empty ids are skipped by autoSize but column objects are measured', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    const widths = await page.evaluate(async columns => {
      const api = (window as unknown as EmptyIdWindow).__api;
      api.setGridOption('columnDefs', columns);
      await new Promise(resolve => setTimeout(resolve, 180));
      api.autoSizeColumns(['']);
      await new Promise(resolve => setTimeout(resolve, 180));
      const stringWidth = api.getColumnState().find(entry => entry.colId === '')?.width ?? null;
      api.autoSizeColumns([api.getColumn('')]);
      await new Promise(resolve => setTimeout(resolve, 180));
      const objectWidth = api.getColumnState().find(entry => entry.colId === '')?.width ?? null;
      return { stringWidth, objectWidth };
    }, [{ colId: '', field: 'name', headerName: 'A very long empty column header', width: 120 }]);
    expect(widths.stringWidth, side).toBe(120);
    expect(widths.objectWidth, side).toBeGreaterThan(120);
  }
});

test('M7 round-53 OpenGrid keyboard reorder accepts empty pick targets and handles Escape', async ({ page }) => {
  await page.goto('/opengrid/#/column-menu');
  await page.waitForFunction(() => Boolean((window as unknown as EmptyIdWindow).__api));
  await page.evaluate(async columns => {
    const api = (window as unknown as EmptyIdWindow).__api;
    api.setGridOption('columnDefs', columns);
    await new Promise(resolve => setTimeout(resolve, 180));
  }, defs);

  const cityGrip = page.locator('[data-og-move-column="city"]');
  await cityGrip.focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => page.evaluate(() =>
    (window as unknown as EmptyIdWindow).__api.getColumnState().map(entry => entry.colId))).toEqual(['city', '']);

  const emptyGrip = page.locator('[data-og-move-column=""]');
  await emptyGrip.click();
  await expect(emptyGrip).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-og-col-pick-target="true"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(emptyGrip).toHaveAttribute('aria-pressed', 'false');
});
