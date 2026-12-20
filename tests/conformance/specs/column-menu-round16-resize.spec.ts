import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface GridColumn { getColId(): string }
interface GridEvent {
  source?: string;
  finished?: boolean;
  column?: GridColumn | null;
  columns?: GridColumn[];
}
interface ResizeTrace {
  source?: string;
  finished?: boolean;
  column: string | null;
  columns: string[];
}
interface StateEntry { colId: string; width?: number; pinned?: string | null }
interface R16Api {
  addEventListener(type: string, listener: (event: GridEvent) => void): void;
  getColumnState(): StateEntry[];
  resetColumnState(): void;
  setColumnWidths(entries: Array<{ key: string; newWidth: number }>): void;
  setGridOption(key: string, value: unknown): void;
}
interface R16Window extends Window { __api: R16Api; __r16Resizes: ResizeTrace[] }

const DEFS = [
  { field: 'id', width: 140 },
  { field: 'name', width: 160 },
  { field: 'score', width: 120 },
];

async function load(
  page: Page,
  side: Side,
  columnDefs: Array<Record<string, unknown>> = DEFS,
  defaultColDef?: Record<string, unknown>,
): Promise<void> {
  await gotoSide(page, side);
  await page.evaluate(params => {
    const target = window as unknown as R16Window;
    const api = target.__api;
    if (params.defaultColDef) api.setGridOption('defaultColDef', params.defaultColDef);
    api.setGridOption('columnDefs', params.columnDefs);
    api.resetColumnState();
    target.__r16Resizes = [];
    api.addEventListener('columnResized', event => target.__r16Resizes.push({
      ...(event.source !== undefined ? { source: event.source } : {}),
      ...(event.finished !== undefined ? { finished: event.finished } : {}),
      column: event.column === null ? null : event.column?.getColId() ?? null,
      columns: event.columns?.map(column => column.getColId()) ?? [],
    }));
  }, { columnDefs, defaultColDef });
  await page.waitForTimeout(150);
}

function header(page: Page, id: string) {
  return page.locator(`.ag-header-cell[col-id="${id}"], .og-header-cell[data-og-col-id="${id}"]`).first();
}

async function headerBox(page: Page, id: string) {
  const box = await header(page, id).boundingBox();
  if (!box) throw new Error(`Missing ${id} header`);
  return box;
}

async function stateWidth(page: Page, id: string): Promise<number | undefined> {
  return page.evaluate(colId => (window as unknown as R16Window).__api
    .getColumnState().find(entry => entry.colId === colId)?.width, id);
}

async function dragResize(page: Page, id: string, delta: number): Promise<void> {
  const target = header(page, id);
  const box = await headerBox(page, id);
  const handle = target.locator('.ag-header-cell-resize, .og-resizer').first();
  const handleBox = await handle.boundingBox();
  if (!handleBox) throw new Error(`Missing visible ${id} resize handle`);
  const x = handleBox.x + handleBox.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + delta, y, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(180);
}

test.describe('M7 round-16 resize parity', () => {
  test('definition, pointer and API widths exceed 960 with live single-column events', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [{ field: 'id', width: 1100 }, { field: 'name', width: 200 }]);
      expect(await stateWidth(page, 'id'), side).toBe(1100);
      expect(Math.round((await headerBox(page, 'id')).width), side).toBe(1100);

      await page.evaluate(() => {
        const api = (window as unknown as R16Window).__api;
        api.setGridOption('columnDefs', [{ field: 'id', width: 900 }, { field: 'name', width: 200 }]);
      });
      await page.waitForTimeout(150);
      await page.evaluate(() => { (window as unknown as R16Window).__r16Resizes = []; });
      await dragResize(page, 'id', 120);
      expect(await stateWidth(page, 'id'), side).toBe(1020);
      expect(Math.round((await headerBox(page, 'id')).width), side).toBe(1020);

      const events = await page.evaluate(() => (window as unknown as R16Window).__r16Resizes);
      expect(events.length, side).toBeGreaterThanOrEqual(3);
      expect(events.every(event => event.source === 'uiColumnResized'), side).toBe(true);
      expect(events.slice(0, -1).every(event => event.finished === false), side).toBe(true);
      expect(events.at(-1), side).toEqual({
        source: 'uiColumnResized', finished: true, column: 'id', columns: ['id'],
      });
      expect(events.filter(event => event.finished === true), side).toHaveLength(1);

      await page.evaluate(() => {
        (window as unknown as R16Window).__api.setColumnWidths([{ key: 'id', newWidth: 1100 }]);
      });
      await page.waitForTimeout(150);
      expect(await stateWidth(page, 'id'), side).toBe(1100);
      expect(Math.round((await headerBox(page, 'id')).width), side).toBe(1100);
    }
  });

  test('resizable false survives direct and default definitions with leaf overrides', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [
        { field: 'id', width: 100, resizable: false },
        { field: 'name', width: 160 },
      ]);
      const direct = await page.evaluate(() => {
        const result: Record<string, boolean> = {};
        for (const id of ['id', 'name']) {
          const cell = document.querySelector(
            `.ag-header-cell[col-id="${id}"], .og-header-cell[data-og-col-id="${id}"]`,
          );
          const handle = cell?.querySelector('.ag-header-cell-resize, .og-resizer');
          result[id] = Boolean(handle?.getBoundingClientRect().width);
        }
        return result;
      });
      expect(direct, side).toEqual({ id: false, name: true });

      await load(page, side, [
        { field: 'id', width: 100 },
        { field: 'name', width: 160, resizable: true },
      ], { resizable: false });
      const inherited = await page.evaluate(() => {
        const result: Record<string, boolean> = {};
        for (const id of ['id', 'name']) {
          const cell = document.querySelector(
            `.ag-header-cell[col-id="${id}"], .og-header-cell[data-og-col-id="${id}"]`,
          );
          const handle = cell?.querySelector('.ag-header-cell-resize, .og-resizer');
          result[id] = Boolean(handle?.getBoundingClientRect().width);
        }
        return result;
      });
      expect(inherited, side).toEqual({ id: false, name: true });
    }
  });

  test('right-pinned resize handle is left-facing and dragging reverses the delta', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [
        { field: 'name', width: 200 },
        { field: 'score', width: 200 },
        { field: 'id', width: 100, pinned: 'right' },
      ]);
      const before = await headerBox(page, 'id');
      const handle = header(page, 'id').locator('.ag-header-cell-resize, .og-resizer').first();
      const handleBox = await handle.boundingBox();
      if (!handleBox) throw new Error('Missing right-pinned resize handle');
      expect(Math.round(handleBox.x - before.x), side).toBe(-3);

      await dragResize(page, 'id', -30);
      expect(await stateWidth(page, 'id'), side).toBe(130);
      expect(Math.round((await headerBox(page, 'id')).width), side).toBe(130);
      await dragResize(page, 'id', 20);
      expect(await stateWidth(page, 'id'), side).toBe(110);
      expect(Math.round((await headerBox(page, 'id')).width), side).toBe(110);

      await header(page, 'id').focus();
      await page.keyboard.down('Alt');
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.up('Alt');
      await page.waitForTimeout(150);
      expect(await stateWidth(page, 'id'), side).toBe(112);
      await page.keyboard.down('Alt');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.up('Alt');
      await page.waitForTimeout(150);
      expect(await stateWidth(page, 'id'), side).toBe(110);
    }
  });
});
