import { expect, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

export type ColumnDef = Record<string, unknown>;
export type RowData = Record<string, unknown>;

interface PopupTrace {
  hasSrc: boolean;
  mouseEvent: boolean;
  colId: string | null;
}

interface TestApi {
  updateGridOptions(options: Record<string, unknown>): void;
  hidePopupMenu(): void;
  setColumnsVisible(keys: string[], visible: boolean): void;
  resetColumnState(): void;
  getColumnState(): Array<{ colId: string; sort?: string | null }>;
  getColumn(id: string): { getActualWidth?(): number } | undefined;
}

interface TestWindow extends Window {
  __api: TestApi;
  __popups: PopupTrace[];
}

export interface ActivePoint {
  colId: string | null;
  role: string | null;
  rowIndex: string | null;
  headerRow: string | null;
  pinnedSide: 'top' | 'bottom' | null;
  domId: string | null;
  text: string;
  inMenu: boolean;
}

export async function setupRound105(
  page: Page,
  side: Side,
  columnDefs: ColumnDef[],
  rowData: RowData[] = [{ id: 'r1' }],
  extra: Record<string, unknown> = {},
): Promise<void> {
  await gotoSide(page, side);
  await page.evaluate(({ defs, rows, options }) => {
    const w = window as unknown as TestWindow;
    w.__popups = [];
    w.__api.updateGridOptions({
      ...options,
      columnDefs: defs,
      rowData: rows,
      getRowId: (params: { data: { id: string } }) => params.data.id,
      postProcessPopup: (params: {
        type: string;
        column?: { getColId?(): string } | null;
        eventSource?: HTMLElement | null;
        mouseEvent?: MouseEvent | null;
      }) => {
        if (params.type !== 'columnMenu') return;
        w.__popups.push({
          hasSrc: Boolean(params.eventSource),
          mouseEvent: Boolean(params.mouseEvent),
          colId: params.column?.getColId?.() ?? null,
        });
      },
    });
  }, { defs: columnDefs, rows: rowData, options: extra });
  await page.waitForTimeout(180);
}

export async function setRows(page: Page, rowData: RowData[]): Promise<void> {
  await page.evaluate(rows => {
    (window as unknown as TestWindow).__api.updateGridOptions({ rowData: rows });
  }, rowData);
  await page.waitForTimeout(180);
}

export async function activePoint(page: Page): Promise<ActivePoint> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    const header = el?.closest<HTMLElement>('[role="columnheader"]');
    const cell = el?.closest<HTMLElement>('[role="gridcell"],[role="rowheader"]');
    const bodyRow = cell?.closest<HTMLElement>('.og-row,.og-row-pinned,[row-index]');
    const pinned = cell?.closest<HTMLElement>('[data-og-pinned-row],.ag-floating-top,.ag-floating-bottom');
    const pinnedSide = pinned?.getAttribute('data-og-pinned-row')
      ?? (pinned?.classList.contains('ag-floating-top') ? 'top' : pinned ? 'bottom' : null);
    return {
      colId: header?.getAttribute('data-og-col-id') ?? header?.getAttribute('col-id')
        ?? cell?.getAttribute('data-og-col-id') ?? cell?.getAttribute('col-id') ?? null,
      role: el?.getAttribute('role') ?? null,
      rowIndex: bodyRow?.getAttribute('data-og-row-index') ?? bodyRow?.getAttribute('row-index')
        ?? bodyRow?.getAttribute('data-og-pinned-row-index') ?? null,
      headerRow: header?.parentElement?.getAttribute('aria-rowindex') ?? null,
      pinnedSide: pinnedSide as 'top' | 'bottom' | null,
      domId: el?.id || null,
      text: (el?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60),
      inMenu: Boolean(el?.closest('[role="menu"]')),
    };
  });
}

export async function focusHeader(page: Page, colId: string): Promise<void> {
  await page.locator(`[role="columnheader"][data-og-col-id="${colId}"], `
    + `[role="columnheader"][col-id="${colId}"]`).last().evaluate(el => (el as HTMLElement).focus());
  await page.waitForTimeout(40);
}

export async function focusCell(page: Page, rowIndex: number, colId: string): Promise<void> {
  await page.locator(`[row-index="${rowIndex}"] [col-id="${colId}"], `
    + `[data-og-row-index="${rowIndex}"] [data-og-col-id="${colId}"]`).first()
    .evaluate(el => (el as HTMLElement).focus());
  await page.waitForTimeout(40);
}

export async function focusGroup(page: Page, text: string): Promise<void> {
  await page.locator('[role="columnheader"]').filter({ hasText: text }).first()
    .evaluate(el => (el as HTMLElement).focus());
  await page.waitForTimeout(40);
}

export async function key(page: Page, chord: string): Promise<void> {
  await page.keyboard.press(chord);
  await page.waitForTimeout(90);
}

export async function expectColId(page: Page, colId: string): Promise<void> {
  await expect.poll(async () => (await activePoint(page)).colId).toBe(colId);
}

export async function popups(page: Page): Promise<PopupTrace[]> {
  return page.evaluate(() => (window as unknown as TestWindow).__popups);
}

export async function clearPopups(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as TestWindow;
    w.__api.hidePopupMenu();
    w.__popups = [];
  });
  await page.waitForTimeout(70);
}

export async function sorts(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as TestWindow).__api.getColumnState()
    .filter(column => column.sort).map(column => `${column.colId}:${column.sort}`));
}

export async function hideColumns(page: Page, keys: string[]): Promise<void> {
  await page.evaluate(ids => {
    (window as unknown as TestWindow).__api.setColumnsVisible(ids, false);
  }, keys);
  await page.waitForTimeout(180);
}

export async function columnWidth(page: Page, colId: string): Promise<number> {
  return page.evaluate(id =>
    (window as unknown as TestWindow).__api.getColumn(id)?.getActualWidth?.() ?? 0, colId);
}

export async function addFocusButtons(page: Page): Promise<void> {
  await page.evaluate(() => {
    const before = document.createElement('button');
    before.id = 'before-r105';
    before.textContent = 'Before';
    document.body.prepend(before);
    const after = document.createElement('button');
    after.id = 'after-r105';
    after.textContent = 'After';
    document.body.append(after);
  });
}
