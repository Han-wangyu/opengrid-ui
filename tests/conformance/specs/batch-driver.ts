import { expect, type Page } from '@playwright/test';

export const REFERENCE_URL = '/reference/batch-edit.html';
export const OPENGRID_URL = '/opengrid/#/batch-edit';

export type SideName = 'ref' | 'og';

export interface CellTarget {
  rowIndex: number;
  colId: string;
  rowPinned?: 'top' | 'bottom';
}

export interface NormalizedChange {
  rowIndex: number;
  hasRowPinned: boolean;
  rowPinned: string | null;
  columnId: string;
  oldValue: unknown;
  newValue: unknown;
}

export interface NormalizedEvent {
  type: string;
  own: Record<string, boolean>;
  rowIndex?: number;
  hasRowPinned: boolean;
  rowPinned: string | null;
  columnId?: string;
  value?: unknown;
  oldValue?: unknown;
  newValue?: unknown;
  newRawValue?: unknown;
  valueChanged?: boolean;
  source?: string;
  data?: unknown;
  changes?: NormalizedChange[];
}

interface SideConfig {
  url: string;
  readySelector: string;
  editorInput: string;
  inlineEditor: string;
  markers: string;
  cell(target: CellTarget): string;
  rowBatchTokens: string;
}

const SIDE_CONFIG: Record<SideName, SideConfig> = {
  ref: {
    url: REFERENCE_URL,
    readySelector: '#grid .ag-row',
    editorInput: '#grid .ag-cell-inline-editing input',
    inlineEditor: '#grid .ag-cell-inline-editing',
    markers: '#grid .ag-cell-batch-edit',
    rowBatchTokens: '#grid [class*="row-batch-edit"]',
    cell: target => (target.rowPinned
      ? `#grid .ag-row[row-index="${target.rowPinned === 'top' ? 't' : 'b'}-${target.rowIndex}"] .ag-cell[col-id="${target.colId}"]`
      : `#grid .ag-row[row-index="${target.rowIndex}"] .ag-cell[col-id="${target.colId}"]`),
  },
  og: {
    url: OPENGRID_URL,
    readySelector: '#grid .og-row',
    editorInput: '#grid .og-batch-edit-host input.og-cell-editor',
    inlineEditor: '#grid .og-batch-edit-host',
    markers: '#grid .og-cell-batch-edit',
    rowBatchTokens: '#grid [class*="row-batch-edit"]',
    cell: target => (target.rowPinned
      ? `#grid .og-row-pinned[data-og-pinned-row="${target.rowPinned}"][data-og-pinned-row-index="${target.rowIndex}"] .og-cell[data-og-col-id="${target.colId}"]`
      : `#grid .og-row[data-og-row-index="${target.rowIndex}"] .og-cell[data-og-col-id="${target.colId}"]`),
  },
};

interface BatchWindow {
  __api?: Record<string, (...args: unknown[]) => unknown>;
  __optionApi?: Record<string, (...args: unknown[]) => unknown>;
  __events?: NormalizedEvent[];
  __optionEvents?: NormalizedEvent[];
  __resetEvents?: () => void;
  __rows?: Record<string, unknown>[];
  __pinnedTopRows?: Record<string, unknown>[];
  __pinnedBottomRows?: Record<string, unknown>[];
  __batchReady?: boolean;
}

// Playwright serializes a returned Window as {} (it is not a plain object), so
// the fixture's data keys must be picked explicitly inside evaluate.
function batchWindow(page: Page): Promise<Pick<BatchWindow, '__events' | '__optionEvents' | '__rows' | '__pinnedTopRows' | '__pinnedBottomRows'>> {
  return page.evaluate(() => ({
    __events: (window as unknown as BatchWindow).__events,
    __optionEvents: (window as unknown as BatchWindow).__optionEvents,
    __rows: (window as unknown as BatchWindow).__rows,
    __pinnedTopRows: (window as unknown as BatchWindow).__pinnedTopRows,
    __pinnedBottomRows: (window as unknown as BatchWindow).__pinnedBottomRows,
  }));
}

// v37 dispatches editor and session lifecycle events on a later task than the
// DOM unmount that closes the editor, so an immediate read races that dispatch.
// Poll until the captured event list stays length-stable across two windows.
async function settle(page: Page, key: '__events' | '__optionEvents'): Promise<void> {
  const deadline = Date.now() + 2000;
  let last = -1;
  let stableRounds = 0;
  while (Date.now() < deadline) {
    const length = await page.evaluate(k =>
      (window as unknown as BatchWindow)[k]?.length ?? 0, key);
    if (length === last) {
      stableRounds += 1;
      if (stableRounds >= 2) return;
    } else {
      stableRounds = 0;
      last = length;
    }
    await page.waitForTimeout(30);
  }
}

export async function openGrid(page: Page, side: SideName): Promise<void> {
  const config = SIDE_CONFIG[side];
  await page.goto(config.url);
  await page.waitForFunction(
    () => (window as unknown as BatchWindow).__batchReady === true,
  );
  await expect(page.locator(config.readySelector).first()).toBeVisible();
}

export async function resetEvents(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as BatchWindow).__resetEvents?.());
}

export async function events(page: Page): Promise<NormalizedEvent[]> {
  await settle(page, '__events');
  const w = await batchWindow(page);
  return w.__events ?? [];
}

export async function eventTypes(page: Page): Promise<string[]> {
  return (await events(page)).map(event => event.type);
}

export async function optionEvents(page: Page): Promise<NormalizedEvent[]> {
  await settle(page, '__optionEvents');
  const w = await batchWindow(page);
  return w.__optionEvents ?? [];
}

export async function rowData(page: Page): Promise<Record<string, unknown>[]> {
  const w = await batchWindow(page);
  return JSON.parse(JSON.stringify(w.__rows ?? [])) as Record<string, unknown>[];
}

export async function pinnedRowData(page: Page): Promise<{
  top: Record<string, unknown>[];
  bottom: Record<string, unknown>[];
}> {
  const w = await batchWindow(page);
  return {
    top: JSON.parse(JSON.stringify(w.__pinnedTopRows ?? [])) as Record<string, unknown>[],
    bottom: JSON.parse(JSON.stringify(w.__pinnedBottomRows ?? [])) as Record<string, unknown>[],
  };
}

export async function isBatchEditing(page: Page): Promise<boolean> {
  return page.evaluate(() => Boolean((window as unknown as BatchWindow).__api?.isBatchEditing()));
}

export async function startBatchEdit(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as BatchWindow).__api?.startBatchEdit());
}

export async function commitBatchEdit(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as BatchWindow).__api?.commitBatchEdit());
}

export async function cancelBatchEdit(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as BatchWindow).__api?.cancelBatchEdit());
  // Cancelling discards the whole session, so no batch marker may survive on
  // either implementation. og's React commit flushes on a later task than the
  // API call, so wait for the removal instead of reading the stale DOM.
  await expect(page.locator('#grid .og-cell-batch-edit, #grid .ag-cell-batch-edit'))
    .toHaveCount(0);
}

export async function startEditingCell(page: Page, target: CellTarget): Promise<unknown> {
  // v37's wire param is colKey (string id or Column bean); the compat facade
  // speaks the same dialect and translates it to its internal columnId.
  return page.evaluate(params =>
    (window as unknown as BatchWindow).__api?.startEditingCell(params), {
    rowIndex: target.rowIndex,
    colKey: target.colId,
    ...(target.rowPinned ? { rowPinned: target.rowPinned } : {}),
  });
}

export async function stopEditing(page: Page, cancel = false): Promise<void> {
  await page.evaluate(flag =>
    (window as unknown as BatchWindow).__api?.stopEditing(flag), cancel);
}

export async function destroyOptionGrid(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as BatchWindow).__optionApi?.destroy());
}

export async function optionGridDestroyed(page: Page): Promise<boolean> {
  return page.evaluate(() => Boolean((window as unknown as BatchWindow).__optionApi?.isDestroyed()));
}

export async function startOptionEditing(page: Page): Promise<void> {
  await page.evaluate(() =>
    (window as unknown as BatchWindow).__optionApi?.startEditingCell({ rowIndex: 0, colKey: 'name' }));
}

export async function startOptionBatch(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as BatchWindow).__optionApi?.startBatchEdit());
}

export async function commitOptionBatch(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as BatchWindow).__optionApi?.commitBatchEdit());
}

export async function stageEdit(
  page: Page,
  side: SideName,
  target: CellTarget,
  value: string,
): Promise<void> {
  await startEditingCell(page, target);
  const input = page.locator(SIDE_CONFIG[side].editorInput).first();
  await expect(input).toBeVisible();
  await input.fill(value);
  await page.keyboard.press('Enter');
  await expect(input).toHaveCount(0);
}

export async function openAndEscape(
  page: Page,
  side: SideName,
  target: CellTarget,
  value: string,
): Promise<void> {
  await startEditingCell(page, target);
  const input = page.locator(SIDE_CONFIG[side].editorInput).first();
  await expect(input).toBeVisible();
  await input.fill(value);
  await page.keyboard.press('Escape');
  await expect(input).toHaveCount(0);
}

export async function editorCount(page: Page, side: SideName): Promise<number> {
  return page.locator(SIDE_CONFIG[side].inlineEditor).count();
}

export async function markerCount(page: Page, side: SideName): Promise<number> {
  return page.locator(SIDE_CONFIG[side].markers).count();
}

export async function rowBatchTokenCount(page: Page, side: SideName): Promise<number> {
  return page.locator(SIDE_CONFIG[side].rowBatchTokens).count();
}

export async function cellText(page: Page, side: SideName, target: CellTarget): Promise<string | null> {
  const locator = page.locator(SIDE_CONFIG[side].cell(target)).first();
  return locator.textContent();
}

// Owner-prefix-agnostic class tokens so the two renderers share one contract;
// product code itself must never carry the ag- prefix.
export async function cellClasses(page: Page, side: SideName, target: CellTarget): Promise<string[]> {
  const tokens = await page.locator(SIDE_CONFIG[side].cell(target)).first()
    .evaluate(el => (el as HTMLElement).className.split(/\s+/));
  return tokens
    .map(token => token.replace(/^(ag|og)-/, ''))
    .sort();
}

export async function cellColors(
  page: Page,
  side: SideName,
  target: CellTarget,
): Promise<{ backgroundColor: string; color: string }> {
  return page.locator(SIDE_CONFIG[side].cell(target)).first().evaluate(el => {
    const style = getComputedStyle(el);
    return { backgroundColor: style.backgroundColor, color: style.color };
  });
}

export async function cellOwnKeys(
  page: Page,
  side: SideName,
  target: CellTarget,
): Promise<string[]> {
  return page.locator(SIDE_CONFIG[side].cell(target)).first()
    .evaluate(el => [...el.attributes].map(attribute => attribute.name).sort());
}
