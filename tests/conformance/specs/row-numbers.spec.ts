import { expect, test, type Page } from '@playwright/test';

const REFERENCE_URL = '/reference/row-numbers.html';
const OPENGRID_URL = '/opengrid/#/row-numbers';

const GRID_IDS = ['grid-basic', 'grid-options', 'grid-wide', 'grid-callback', 'grid-grouped'] as const;

interface CellTrace {
  role: string | null;
  text: string | null;
  classes: string[];
  colIndex: string | null;
}

interface GroupedHeaderTrace {
  // Columnheader-role cells carrying the row-number column id (both sides
  // expose exactly one, even though their filler models differ).
  rowNumberHeaders: { role: string | null; ariaLabel: string | null }[];
  // A presentation-role filler must never keep an accessible name.
  labelledPresentationCells: number;
  groupCells: { role: string | null; ariaLabel: string | null; text: string }[];
  leafRow: { colId: string; role: string | null; ariaLabel: string | null }[];
}

interface GridTrace {
  header: {
    role: string | null;
    ariaLabel: string | null;
    classes: string[];
    width: number;
    resizerCount: number;
  };
  firstBodyCell: CellTrace;
  fifthBodyCell: CellTrace;
  callbackCell: CellTrace;
  pinnedTop: CellTrace[];
  pinnedBottom: CellTrace[];
  groupedHeader?: GroupedHeaderTrace;
}

async function openReference(page: Page): Promise<void> {
  await page.goto(REFERENCE_URL);
  await page.waitForFunction(() => (window as unknown as { __refReady?: boolean }).__refReady === true);
  // The ready flag flips after the last createGrid returns; wait for the
  // last grid's real header so future dynamic setGridOption cases stay safe.
  await page.waitForFunction(() =>
    document.querySelector('#grid-grouped .ag-header-cell[col-id="ag-Grid-RowNumbersColumn"]') !== null);
}

async function openOpenGrid(page: Page): Promise<void> {
  await page.goto(OPENGRID_URL);
  await page.waitForFunction(() => (window as unknown as { __rowNumbersReady?: boolean }).__rowNumbersReady === true);
  // The ready flag flips after createGrid returns, but the last grid's React
  // commit can land one tick later; wait for real DOM rather than the flag.
  await page.waitForFunction(() =>
    document.querySelector('#grid-grouped .og-header-row') !== null);
}

async function collectReference(page: Page): Promise<Record<string, GridTrace>> {
  return page.evaluate((gridIds) => {
    // Playwright serializes only this function, not its closure, so the
    // row-number class filter is inlined inside each browser callback. The
    // ag-/og- owner prefix is stripped so the differential assertion compares
    // semantic class contracts; product code must never carry the ag- prefix.
    const classesOf = (value: string | null): string[] =>
      (value ?? '').split(/\s+/)
        .filter(token => token.includes('row-number'))
        .map(token => token.replace(/^(ag|og)-/, ''))
        .sort();
    const readCell = (cell: Element | null): CellTrace => ({
      role: cell?.getAttribute('role') ?? null,
      text: cell?.textContent ?? null,
      classes: classesOf(cell?.getAttribute('class') ?? null),
      colIndex: cell?.getAttribute('aria-colindex') ?? null,
    });
    const trace: Record<string, GridTrace> = {};
    for (const gridId of gridIds) {
      const root = document.querySelector(`#${gridId} .ag-root-wrapper`) ?? document.querySelector(`#${gridId}`);
      const header = root!.querySelector('.ag-header-cell[col-id="ag-Grid-RowNumbersColumn"]')!;
      const firstRow = root!.querySelector('.ag-row:not(.ag-row-pinned):not(.ag-row-pinned-top):not(.ag-row-pinned-bottom)')!;
      const fifthRow = root!.querySelector('.ag-row[row-index="4"]:not(.ag-row-pinned):not(.ag-row-pinned-top):not(.ag-row-pinned-bottom)');
      const cellAt = (row: Element | null): Element | null =>
        row?.querySelector('.ag-cell[col-id="ag-Grid-RowNumbersColumn"]') ?? null;
      const pinnedCells = (selector: string): CellTrace[] =>
        [...root!.querySelectorAll(selector)].map(row => readCell(cellAt(row)));
      const callbackRow = root!.querySelector('.ag-row[row-index="0"]');
      const groupedHeader: GroupedHeaderTrace | undefined = gridId === 'grid-grouped' ? {
        rowNumberHeaders: [...root!.querySelectorAll('.ag-header-cell[col-id="ag-Grid-RowNumbersColumn"]')]
          .map(cell => ({ role: cell.getAttribute('role'), ariaLabel: cell.getAttribute('aria-label') }))
          .filter(entry => entry.role === 'columnheader'),
        labelledPresentationCells: [...root!.querySelectorAll('.ag-header [role="presentation"]')]
          .filter(cell => cell.getAttribute('aria-label') !== null).length,
        groupCells: [...root!.querySelectorAll('.ag-header-group-cell')].map(cell => ({
          role: cell.getAttribute('role'),
          ariaLabel: cell.getAttribute('aria-label'),
          text: (cell.textContent ?? '').trim(),
        })),
        leafRow: [...[...root!.querySelectorAll('.ag-header-row')].at(-1)!.querySelectorAll('.ag-header-cell')]
          .map(cell => ({
            colId: cell.getAttribute('col-id') ?? '',
            role: cell.getAttribute('role'),
            ariaLabel: cell.getAttribute('aria-label'),
          })),
      } : undefined;
      trace[gridId] = {
        header: {
          role: header.getAttribute('role'),
          ariaLabel: header.getAttribute('aria-label'),
          classes: classesOf(header.getAttribute('class')),
          width: (header as HTMLElement).offsetWidth,
          // v37 always renders eResize but hides it (zero width) for a locked
          // column; count only visible handles so it lines up with OpenGrid's
          // conditional SizeHandle rendering.
          resizerCount: [...header.querySelectorAll('.ag-header-cell-resize')]
            .filter(element => (element as HTMLElement).offsetWidth > 0).length,
        },
        firstBodyCell: readCell(cellAt(firstRow)),
        fifthBodyCell: readCell(cellAt(fifthRow)),
        callbackCell: readCell(gridId === 'grid-callback' ? cellAt(callbackRow) : null),
        pinnedTop: pinnedCells('.ag-grid-pinned-top-rows .ag-row-pinned'),
        pinnedBottom: pinnedCells('.ag-grid-pinned-bottom-rows .ag-row-pinned'),
        ...(groupedHeader ? { groupedHeader } : {}),
      };
    }
    return trace;
  }, GRID_IDS as unknown as string[]);
}

async function collectOpenGrid(page: Page): Promise<Record<string, GridTrace>> {
  return page.evaluate((gridIds) => {
    const classesOf = (value: string | null): string[] =>
      (value ?? '').split(/\s+/)
        .filter(token => token.includes('row-number'))
        .map(token => token.replace(/^(ag|og)-/, ''))
        .sort();
    const readCell = (cell: Element | null): CellTrace => ({
      role: cell?.getAttribute('role') ?? null,
      text: cell?.textContent ?? null,
      classes: classesOf(cell?.getAttribute('class') ?? null),
      colIndex: cell?.getAttribute('aria-colindex') ?? null,
    });
    const trace: Record<string, GridTrace> = {};
    for (const gridId of gridIds) {
      const root = document.querySelector(`#${gridId}`)!;
      // Grouped headers render a presentation-role placeholder before the leaf;
      // the trace targets the leaf header, matching the v37 spanning cell.
      const header = root.querySelector('.og-header-cell[data-og-col-id="og-Grid-RowNumbersColumn"]:not([role="presentation"])')!;
      const firstRow = root.querySelector('.og-body .og-row')!;
      const fifthRow = root.querySelector('.og-body .og-row[data-og-row-index="4"]');
      const cellAt = (row: Element | null): Element | null =>
        row?.querySelector('.og-cell[data-og-col-id="og-Grid-RowNumbersColumn"]') ?? null;
      const pinnedCells = (selector: string): CellTrace[] =>
        [...root.querySelectorAll(selector)].map(row => readCell(cellAt(row)));
      const groupedHeader: GroupedHeaderTrace | undefined = gridId === 'grid-grouped' ? {
        rowNumberHeaders: [...root.querySelectorAll('.og-header-cell[data-og-col-id="og-Grid-RowNumbersColumn"]')]
          .map(cell => ({ role: cell.getAttribute('role'), ariaLabel: cell.getAttribute('aria-label') }))
          .filter(entry => entry.role === 'columnheader'),
        labelledPresentationCells: [...root.querySelectorAll('.og-header [role="presentation"]')]
          .filter(cell => cell.getAttribute('aria-label') !== null).length,
        groupCells: [...root.querySelectorAll('.og-header-cell[aria-colspan]')].map(cell => ({
          role: cell.getAttribute('role'),
          ariaLabel: cell.getAttribute('aria-label'),
          text: (cell.textContent ?? '').trim(),
        })),
        leafRow: [...[...root.querySelectorAll('.og-header-row')].at(-1)!.querySelectorAll('.og-header-cell')]
          .map(cell => ({
            colId: cell.getAttribute('data-og-col-id') ?? '',
            role: cell.getAttribute('role'),
            ariaLabel: cell.getAttribute('aria-label'),
          })),
      } : undefined;
      trace[gridId] = {
        header: {
          role: header.getAttribute('role'),
          ariaLabel: header.getAttribute('aria-label'),
          classes: classesOf(header.getAttribute('class')),
          width: (header as HTMLElement).offsetWidth,
          resizerCount: header.querySelectorAll('.og-resizer').length,
        },
        firstBodyCell: readCell(cellAt(firstRow)),
        fifthBodyCell: readCell(cellAt(fifthRow)),
        callbackCell: readCell(gridId === 'grid-callback' ? cellAt(firstRow) : null),
        pinnedTop: pinnedCells('.og-row-pinned[data-og-pinned-row="top"]'),
        pinnedBottom: pinnedCells('.og-row-pinned[data-og-pinned-row="bottom"]'),
        ...(groupedHeader ? { groupedHeader } : {}),
      };
    }
    return trace;
  }, GRID_IDS as unknown as string[]);
}

test.describe('M7 row-numbers-column conformance', () => {
  test('synthetic column structure, numbering, classes and pinned rows match the v37 reference', async ({ page }) => {
    await openReference(page);
    const reference = await collectReference(page);

    await openOpenGrid(page);
    const opengrid = await collectOpenGrid(page);

    for (const gridId of GRID_IDS) {
      expect(opengrid[gridId].header).toEqual(reference[gridId].header);
      expect(opengrid[gridId].firstBodyCell).toEqual(reference[gridId].firstBodyCell);
      expect(opengrid[gridId].fifthBodyCell).toEqual(reference[gridId].fifthBodyCell);
      expect(opengrid[gridId].pinnedTop).toEqual(reference[gridId].pinnedTop);
      expect(opengrid[gridId].pinnedBottom).toEqual(reference[gridId].pinnedBottom);
    }
    expect(opengrid['grid-callback'].callbackCell).toEqual(reference['grid-callback'].callbackCell);
  });

  test('numbers each pinned container locally from 1 across all pinned rows on both sides', async ({ page }) => {
    await openReference(page);
    const reference = await collectReference(page);
    await openOpenGrid(page);
    const opengrid = await collectOpenGrid(page);

    for (const side of ['pinnedTop', 'pinnedBottom'] as const) {
      const expected = reference['grid-basic'][side].map(cell => cell.text);
      expect(expected).toEqual(['1', '2', '3']);
      expect(opengrid['grid-basic'][side].map(cell => cell.text)).toEqual(expected);
    }
  });

  test('keeps the grouped-header accessible-name contract identical across filler models', async ({ page }) => {
    await openReference(page);
    const reference = await collectReference(page);
    await openOpenGrid(page);
    const opengrid = await collectOpenGrid(page);

    const refGrouped = reference['grid-grouped'].groupedHeader!;
    const ogGrouped = opengrid['grid-grouped'].groupedHeader!;
    expect(ogGrouped.rowNumberHeaders).toEqual(refGrouped.rowNumberHeaders);
    expect(ogGrouped.rowNumberHeaders).toEqual([{ role: 'columnheader', ariaLabel: 'Row Number' }]);
    expect(refGrouped.labelledPresentationCells).toBe(0);
    expect(ogGrouped.labelledPresentationCells).toBe(0);
    expect(ogGrouped.groupCells).toEqual(refGrouped.groupCells);
    expect(ogGrouped.leafRow.map(cell => ({ ...cell, colId: cell.colId.replace(/^(ag|og)-/, '') })))
      .toEqual(refGrouped.leafRow.map(cell => ({ ...cell, colId: cell.colId.replace(/^(ag|og)-/, '') })));
  });

  test('autosize grows the column past the 60px default once row count demands it on both sides', async ({ page }) => {
    await openReference(page);
    const referenceWide = await collectReference(page);
    expect(referenceWide['grid-wide'].header.width).toBeGreaterThan(60);
    expect(referenceWide['grid-basic'].header.width).toBe(60);

    await openOpenGrid(page);
    const openGridWide = await collectOpenGrid(page);
    expect(openGridWide['grid-wide'].header.width).toBeGreaterThan(60);
    expect(openGridWide['grid-wide'].header.width).toBe(88);
    expect(openGridWide['grid-basic'].header.width).toBe(60);
  });

  test('locks the default column against resize but honors resizable overrides', async ({ page }) => {
    await openOpenGrid(page);
    const opengrid = await collectOpenGrid(page);
    expect(opengrid['grid-basic'].header.resizerCount).toBe(0);
    expect(opengrid['grid-options'].header.resizerCount).toBe(1);
    expect(opengrid['grid-options'].header.width).toBe(120);
  });

  test('resets a user-resized row-number column after rowNumbers is toggled off and back on', async ({ page }) => {
    const runLifecycle = async (selectors: { header: string; resizer: string }) => {
      const header = () => page.locator(selectors.header);
      await expect(header()).toHaveCount(1);
      // grid-toggle sits below the initial viewport; hover scrolls it into view
      // and mirrors the real user gesture before grabbing the resize handle.
      await header().hover();
      const initial = await header().evaluate(el => (el as HTMLElement).offsetWidth);

      const box = await page.locator(selectors.resizer).boundingBox();
      if (!box) throw new Error('row-number resize handle is missing');
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 6 });
      await page.mouse.up();
      await expect.poll(async () => header().evaluate(el => (el as HTMLElement).offsetWidth))
        .toBeGreaterThan(initial);
      const dragged = await header().evaluate(el => (el as HTMLElement).offsetWidth);

      await page.evaluate(() => {
        const toggle = (window as unknown as {
          __toggleApi?: { setGridOption: (key: string, value: unknown) => void };
        }).__toggleApi;
        toggle!.setGridOption('rowNumbers', false);
      });
      await expect(header()).toHaveCount(0);

      await page.evaluate(() => {
        const toggle = (window as unknown as {
          __toggleApi?: { setGridOption: (key: string, value: unknown) => void };
        }).__toggleApi;
        toggle!.setGridOption('rowNumbers', true);
      });
      await expect(header()).toHaveCount(1);
      const reset = await header().evaluate(el => (el as HTMLElement).offsetWidth);
      return { initial, dragged, reset };
    };

    await openReference(page);
    const reference = await runLifecycle({
      header: '#grid-toggle .ag-header-cell[col-id="ag-Grid-RowNumbersColumn"]',
      resizer: '#grid-toggle .ag-header-cell[col-id="ag-Grid-RowNumbersColumn"] .ag-header-cell-resize',
    });

    await openOpenGrid(page);
    const opengrid = await runLifecycle({
      header: '#grid-toggle .og-header-cell[data-og-col-id="og-Grid-RowNumbersColumn"]',
      resizer: '#grid-toggle .og-header-cell[data-og-col-id="og-Grid-RowNumbersColumn"] .og-resizer',
    });

    expect(opengrid.initial).toBe(reference.initial);
    expect(Math.abs(opengrid.dragged - reference.dragged)).toBeLessThanOrEqual(2);
    expect(opengrid.reset).toBe(reference.reset);
    expect(opengrid.reset).toBe(opengrid.initial);
  });
});
