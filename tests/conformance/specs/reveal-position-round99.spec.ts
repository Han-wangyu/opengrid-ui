import { expect, test } from '@playwright/test';

interface RevealApi {
  updateGridOptions(options: Record<string, unknown>): void;
  ensureIndexVisible(index: number, position?: string): void;
  ensureColumnVisible(key: string, position?: string): void;
}

test('@m7 positioned reveal aligns both axes and replays same-tick requests', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/opengrid/#/column-menu');
  await page.waitForFunction(() => Boolean((window as unknown as { __api?: unknown }).__api));

  const result = await page.evaluate(async () => {
    const api = (window as unknown as { __api: RevealApi }).__api;
    const wait = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
    const columns = Array.from({ length: 14 }, (_, index) => ({
      colId: `c${index}`, field: `c${index}`, width: 200,
    }));
    const rows = Array.from({ length: 60 }, (_, row) => ({
      id: `r${row}`,
      ...Object.fromEntries(columns.map(column => [column.field, `${row}:${column.field}`])),
    }));
    const rowId = (params: { data: { id: string } }): string => params.data.id;
    const setRows = (data: typeof rows): void => {
      api.updateGridOptions({
        columnDefs: columns, rowData: data, rowHeight: 36, getRowId: rowId,
        pinnedTopRowData: [], pinnedBottomRowData: [],
      });
    };
    setRows(rows);
    await wait(180);

    const scroller = document.querySelector('.og-scroll') as HTMLElement;
    const rowGap = (index: number) => {
      const row = document.querySelector(`[data-og-row-index="${index}"]`) as HTMLElement;
      const rect = row.getBoundingClientRect();
      const header = document.querySelector('.og-sticky-top')?.getBoundingClientRect();
      const top = header?.bottom ?? scroller.getBoundingClientRect().top;
      const bottom = scroller.getBoundingClientRect().bottom;
      return { top: rect.top - top, bottom: bottom - rect.bottom, center: rect.top + rect.height / 2 - (top + bottom) / 2 };
    };
    const columnGap = (id: string) => {
      const cell = document.querySelector(`[data-og-col-id="${id}"][role="gridcell"]`) as HTMLElement;
      const rect = cell.getBoundingClientRect();
      const bounds = scroller.getBoundingClientRect();
      return { left: rect.left - bounds.left, right: bounds.right - rect.right, center: rect.left + rect.width / 2 - (bounds.left + bounds.right) / 2 };
    };

    scroller.scrollTop = 0;
    scroller.scrollLeft = 0;
    await wait(50);
    api.ensureIndexVisible(30, 'top');
    await wait(100);
    const rowTop = rowGap(30);
    api.ensureIndexVisible(30, 'middle');
    await wait(100);
    const rowMiddle = rowGap(30);
    api.ensureIndexVisible(30, 'bottom');
    await wait(100);
    const rowBottom = rowGap(30);

    scroller.scrollLeft = 0;
    await wait(50);
    api.ensureColumnVisible('c7', 'start');
    await wait(100);
    const columnStart = columnGap('c7');
    api.ensureColumnVisible('c7', 'middle');
    await wait(100);
    const columnMiddle = columnGap('c7');
    api.ensureColumnVisible('c7', 'end');
    await wait(100);
    const columnEnd = columnGap('c7');

    const sameTick = [];
    for (const order of ['row-first', 'column-first']) {
      api.updateGridOptions({
        columnDefs: columns, rowData: [{ id: 'short', c0: 'short' }], rowHeight: 36,
        getRowId: rowId, pinnedTopRowData: [], pinnedBottomRowData: [],
      });
      await wait(160);
      api.updateGridOptions({
        columnDefs: columns, rowData: rows, rowHeight: 36, getRowId: rowId,
        pinnedTopRowData: [], pinnedBottomRowData: [],
      });
      if (order === 'row-first') {
        api.ensureIndexVisible(45);
        api.ensureColumnVisible('c9');
      } else {
        api.ensureColumnVisible('c9');
        api.ensureIndexVisible(45);
      }
      await wait(200);
      const row = document.querySelector('[data-og-row-index="45"]');
      const column = document.querySelector('[data-og-col-id="c9"][role="gridcell"]');
      sameTick.push({
        order,
        rowMounted: Boolean(row),
        columnMounted: Boolean(column),
        scrollTop: scroller.scrollTop,
        rowBottom: row ? rowGap(45).bottom : null,
        columnRight: column ? columnGap('c9').right : null,
      });
    }
    return { rowTop, rowMiddle, rowBottom, columnStart, columnMiddle, columnEnd, sameTick };
  });

  expect(Math.abs(result.rowTop.top)).toBeLessThanOrEqual(2);
  expect(Math.abs(result.rowMiddle.center)).toBeLessThanOrEqual(2);
  expect(Math.abs(result.rowBottom.bottom)).toBeLessThanOrEqual(2);
  expect(Math.abs(result.columnStart.left)).toBeLessThanOrEqual(2);
  expect(Math.abs(result.columnMiddle.center)).toBeLessThanOrEqual(2);
  expect(Math.abs(result.columnEnd.right)).toBeLessThanOrEqual(2);
  for (const item of result.sameTick) {
    expect(item.rowMounted).toBe(true);
    expect(item.columnMounted).toBe(true);
    expect(item.scrollTop).toBeGreaterThan(1000);
    expect(Math.abs(item.rowBottom ?? Number.NaN)).toBeLessThanOrEqual(2);
    expect(Math.abs(item.columnRight ?? Number.NaN)).toBeLessThanOrEqual(2);
  }
  expect(errors).toEqual([]);
});
