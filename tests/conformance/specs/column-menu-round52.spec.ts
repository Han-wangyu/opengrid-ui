import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface TestWindow extends Window {
  __api: {
    setGridOption(key: string, value: unknown): void;
    showColumnChooser(params?: { columnLayout?: unknown[] }): void;
    getColumns?(): Array<{ getColId?(): string; getId?(): string }>;
    startBatchEdit?(): void;
    commitBatchEdit?(): void;
    cancelBatchEdit?(): void;
    startEditingCell(params: { rowIndex: number; colKey: string }): void;
    stopEditing(cancel?: boolean): void;
  };
  __rows?: Array<Record<string, unknown>>;
  __batchReady?: boolean;
  __fullRowReady?: boolean;
}

async function chooserRows(page: Page) {
  return page.evaluate(() => [
    ...document.querySelectorAll('[role="dialog"] [role="treeitem"]'),
  ].map(element => ({
    label: (element.textContent || '').replace(/[▾▸]/g, '').trim(),
    checked: element.getAttribute('aria-checked'),
    expanded: element.getAttribute('aria-expanded'),
  })));
}

test('M7 round-52 empty string ids render through the table boundary', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  const scenarios = [
    {
      defs: [
        { colId: '', field: 'name', headerName: 'EmptyColId' },
        { field: 'city', headerName: 'City' },
      ],
      ids: ['', 'city'], headers: ['EmptyColId', 'City'],
    },
    {
      defs: [
        { field: '', headerName: 'EmptyField' },
        { field: 'city', headerName: 'City' },
      ],
      ids: ['', 'city'], headers: ['EmptyField', 'City'],
    },
  ];
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const scenario of scenarios) {
      await page.goto('about:blank');
      await gotoSide(page, side);
      await page.waitForTimeout(160);
      const result = await page.evaluate(async defs => {
        const api = (window as unknown as TestWindow).__api;
        api.setGridOption('columnDefs', defs);
        await new Promise(resolve => setTimeout(resolve, 160));
        return {
          ids: (api.getColumns?.() ?? []).map(column => column.getColId?.() ?? column.getId?.() ?? ''),
          headers: [...document.querySelectorAll('[role="columnheader"]')]
            .map(element => (element.textContent || '').replace(/[☰▾▸]/g, '').trim()),
        };
      }, scenario.defs);
      expect(result.ids, side).toEqual(scenario.ids);
      expect(result.headers, side).toEqual(scenario.headers);
    }
  }
  expect(pageErrors).toEqual([]);
});

test('M7 round-52 explicit colIds win over earlier field ids and default colId is ignored', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    await page.evaluate(() => {
      const api = (window as unknown as TestWindow).__api;
      api.setGridOption('defaultColDef', { colId: 'shared' });
      api.setGridOption('columnDefs', [
        { field: 'name', headerName: 'ByField' },
        { colId: 'name', field: 'city', headerName: 'ByColId' },
      ]);
    });
    await page.waitForTimeout(160);
    const ids = await page.evaluate(() => {
      const api = (window as unknown as TestWindow).__api;
      return (api.getColumns?.() ?? []).map(column => column.getColId?.() ?? column.getId?.());
    });
    expect(ids, side).toEqual(['name_1', 'name']);
  }
});

test('M7 round-52 duplicate custom-layout targets keep their row occurrences', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    await page.evaluate(() => {
      (window as unknown as TestWindow).__api.setGridOption('columnDefs', [
        { field: 'name', headerName: 'Name' },
        { field: 'city', headerName: 'City' },
      ]);
    });
    await page.waitForTimeout(140);
    await page.evaluate(() => {
      (window as unknown as TestWindow).__api.showColumnChooser({
        columnLayout: [
          { headerName: 'G1', children: [{ colId: 'name' }] },
          { headerName: 'G2', children: [{ colId: 'name' }, { colId: 'city' }] },
        ],
      });
    });
    await page.waitForTimeout(160);
    const first = page.locator('[role="dialog"] [role="treeitem"]').first();
    await first.focus();
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(140);
    const collapsed = await chooserRows(page);
    expect(collapsed.map(row => row.label), side).toEqual(['G1', 'G2', 'Name', 'City']);

    await page.locator('[role="dialog"] [role="treeitem"]').nth(2)
      .locator('input[type="checkbox"]').click();
    await page.waitForTimeout(160);
    const toggled = await chooserRows(page);
    expect(toggled.map(row => row.checked), side).toEqual(['false', 'mixed', 'false', 'true']);
  }
});

test('M7 round-52 batch editing inherits default field and valueGetter', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const mode of ['field', 'getter'] as const) {
      await page.goto('about:blank');
      await page.goto(side === 'reference' ? '/reference/batch-edit.html' : '/opengrid/#/batch-edit');
      await page.waitForFunction(() => Boolean((window as unknown as TestWindow).__batchReady));
      const result = await page.evaluate(async editMode => {
        const w = window as unknown as TestWindow;
        const api = w.__api;
        api.setGridOption('defaultColDef', editMode === 'field'
          ? { editable: true, field: 'name' }
          : { editable: true, valueGetter: (params: { data?: { name?: string } }) => `DEF:${params.data?.name}` });
        api.setGridOption('columnDefs', [{ colId: 'v1', headerName: 'V1' }]);
        await new Promise(resolve => setTimeout(resolve, 160));
        api.startBatchEdit?.();
        api.startEditingCell({ rowIndex: 0, colKey: 'v1' });
        await new Promise(resolve => setTimeout(resolve, 140));
        const input = document.querySelector('.ag-cell-inline-editing input, [data-og-col-id="v1"] input, input.ag-input-field-input') as HTMLInputElement | null;
        const initialValue = input?.value ?? null;
        if (input && editMode === 'field') {
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
          setter.call(input, 'Grace');
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
        api.stopEditing(editMode !== 'field');
        if (editMode === 'field') api.commitBatchEdit?.();
        else api.cancelBatchEdit?.();
        await new Promise(resolve => setTimeout(resolve, 140));
        return { initialValue, firstName: w.__rows?.[0]?.name };
      }, mode);
      expect(result.initialValue, `${side}:${mode}`).toBe(mode === 'field' ? 'Ada' : 'DEF:Ada');
      if (mode === 'field') expect(result.firstName, side).toBe('Grace');
    }
  }
});

test('M7 round-52 full-row editing inherits default field and valueGetter', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const mode of ['field', 'getter'] as const) {
      await page.goto('about:blank');
      await page.goto(side === 'reference' ? '/reference/full-row.html' : '/opengrid/#/full-row');
      await page.waitForFunction(() => Boolean((window as unknown as TestWindow).__fullRowReady));
      const initialValue = await page.evaluate(async editMode => {
        const api = (window as unknown as TestWindow).__api;
        api.setGridOption('defaultColDef', editMode === 'field'
          ? { editable: true, field: 'name' }
          : { editable: true, valueGetter: (params: { data?: { name?: string } }) => `DEF:${params.data?.name}` });
        api.setGridOption('columnDefs', [{ colId: 'v1', headerName: 'V1' }]);
        await new Promise(resolve => setTimeout(resolve, 160));
        api.startEditingCell({ rowIndex: 0, colKey: 'v1' });
        await new Promise(resolve => setTimeout(resolve, 180));
        const input = document.querySelector('.ag-cell-inline-editing input, .og-row-cell-editor input, input.og-row-cell-editor') as HTMLInputElement | null;
        const value = input?.value ?? null;
        api.stopEditing(true);
        return value;
      }, mode);
      expect(initialValue, `${side}:${mode}`).toBe(mode === 'field' ? 'Ada' : 'DEF:Ada');
    }
  }
});
