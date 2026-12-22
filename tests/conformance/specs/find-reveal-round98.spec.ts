import { expect, test } from '@playwright/test';

interface RevealApi {
  updateGridOptions(options: Record<string, unknown>): void;
  ensureIndexVisible(index: number): void;
  ensureColumnVisible(key: string): void;
  findNext(): void;
  findGetTotalMatches(): number;
}

test('@m7 reveal keeps visible rows, aligns wide column starts and replays same-tick find data', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/opengrid/#/find');
  await page.waitForFunction(() => Boolean((window as unknown as { __findApi?: unknown }).__findApi));

  const result = await page.evaluate(async () => {
    const api = (window as unknown as { __findApi: RevealApi }).__findApi;
    const wait = async (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
    const columns = Array.from({ length: 12 }, (_, index) => ({
      colId: `c${index}`,
      field: `c${index}`,
      width: index === 4 ? 2000 : 200,
    }));
    const rows = Array.from({ length: 60 }, (_, row) => ({
      id: `r${row}`,
      ...Object.fromEntries(columns.map(column => [column.field, `r${row}-${column.field}`])),
    }));
    api.updateGridOptions({
      columnDefs: columns,
      rowData: rows,
      rowHeight: 36,
      pinnedTopRowData: [],
      pinnedBottomRowData: [],
      getRowId: (params: { data: { id: string } }) => params.data.id,
    });
    await wait(200);

    const scroller = document.querySelector('.og-scroll') as HTMLElement;
    scroller.scrollTop = 0;
    await wait(50);
    api.ensureIndexVisible(3);
    await wait(100);
    const visibleRowTop = scroller.scrollTop;
    api.ensureIndexVisible(40);
    await wait(100);
    const revealedRowTop = scroller.scrollTop;

    scroller.scrollLeft = 0;
    await wait(50);
    api.ensureColumnVisible('c4');
    await wait(100);
    const wideCell = document.querySelector('.og-cell[data-og-col-id="c4"]') as HTMLElement;
    const wide = {
      scrollLeft: scroller.scrollLeft,
      cellLeft: wideCell.getBoundingClientRect().left,
      scrollerLeft: scroller.getBoundingClientRect().left,
    };

    const nextRows = rows.map((row, index) => ({
      ...row,
      c9: index === 50 ? 'TARGET' : row.c9,
    }));
    api.updateGridOptions({ rowData: nextRows, findSearchValue: 'TARGET' });
    api.findNext();
    await wait(200);
    return {
      visibleRowTop,
      revealedRowTop,
      wide,
      find: {
        activeMarks: document.querySelectorAll('.og-find-active-match').length,
        total: api.findGetTotalMatches(),
        targetCells: document.querySelectorAll(
          '[data-og-row-index="50"] [data-og-col-id="c9"]',
        ).length,
        scrollTop: scroller.scrollTop,
      },
    };
  });

  expect(result.visibleRowTop).toBe(0);
  expect(result.revealedRowTop).toBeGreaterThan(0);
  expect(result.wide.scrollLeft).toBeGreaterThan(0);
  expect(Math.abs(result.wide.cellLeft - result.wide.scrollerLeft)).toBeLessThanOrEqual(2);
  expect(result.find.activeMarks).toBe(1);
  expect(result.find.total).toBe(1);
  expect(result.find.targetCells).toBeGreaterThan(0);
  expect(result.find.scrollTop).toBeGreaterThan(result.revealedRowTop - 1);
  expect(errors).toEqual([]);
});
