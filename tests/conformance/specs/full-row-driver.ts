import { expect, type Page } from '@playwright/test';

export const REFERENCE_URL = '/reference/full-row.html';
export const OPENGRID_URL = '/opengrid/#/full-row';

export type SideName = 'ref' | 'og';

export interface CellTarget {
  rowIndex: number;
  colId: string;
  rowPinned?: 'top' | 'bottom';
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
  source?: string;
  valueChanged?: boolean;
}

export interface FocusInfo {
  tag: string;
  col: string | null;
  header: boolean;
  rowPinned: 'top' | 'bottom' | null;
  rowIndex: number | null;
}

interface SideConfig {
  url: string;
  editorInput: string;
  cell(target: CellTarget): string;
  editorAt(target: CellTarget): string;
  header(colId: string): string;
}

function refCell(target: CellTarget): string {
  return target.rowPinned
    ? `#grid .ag-row[row-index="${target.rowPinned === 'top' ? 't' : 'b'}-${target.rowIndex}"] .ag-cell[col-id="${target.colId}"]`
    : `#grid .ag-row[row-index="${target.rowIndex}"] .ag-cell[col-id="${target.colId}"]`;
}

function ogCell(target: CellTarget): string {
  return target.rowPinned
    ? `#grid .og-row-pinned[data-og-pinned-row="${target.rowPinned}"][data-og-pinned-row-index="${target.rowIndex}"] .og-cell[data-og-col-id="${target.colId}"]`
    : `#grid .og-row[data-og-row-index="${target.rowIndex}"] .og-cell[data-og-col-id="${target.colId}"]`;
}

const SIDE_CONFIG: Record<SideName, SideConfig> = {
  ref: {
    url: REFERENCE_URL,
    editorInput: '#grid .ag-cell-inline-editing input',
    cell: refCell,
    editorAt: target => `${refCell(target)} input`,
    header: colId => `#grid .ag-header-cell[col-id="${colId}"]`,
  },
  og: {
    url: OPENGRID_URL,
    editorInput: '#grid .og-row-cell-editor',
    cell: ogCell,
    editorAt: target => `${ogCell(target)} .og-row-cell-editor`,
    header: colId => `#grid .og-header-cell[data-og-col-id="${colId}"]`,
  },
};

interface FullRowWindow {
  __api?: Record<string, (...args: unknown[]) => unknown>;
  __events?: NormalizedEvent[];
  __resetEvents?: () => void;
  __rows?: Record<string, unknown>[];
  __pinnedTopRows?: Record<string, unknown>[];
  __pinnedBottomRows?: Record<string, unknown>[];
  __fullRowReady?: boolean;
}

// Lifecycle events dispatch on a later task than the DOM teardown on both
// sides; poll until the captured list stays length-stable across two windows.
async function settle(page: Page): Promise<void> {
  const deadline = Date.now() + 2000;
  let last = -1;
  let stableRounds = 0;
  while (Date.now() < deadline) {
    const length = await page.evaluate(() =>
      (window as unknown as FullRowWindow).__events?.length ?? 0);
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
  // Hash-routed OpenGrid repeat gotos are same-document no-ops; reload so
  // every call remounts, matching the reference document URL's goto reload.
  if (page.url().endsWith(config.url)) {
    await page.reload();
  } else {
    await page.goto(config.url);
  }
  await page.waitForFunction(
    () => (window as unknown as FullRowWindow).__fullRowReady === true,
  );
  await expect(page.locator(config.cell({ rowIndex: 0, colId: 'name' })).first()).toBeVisible();
}

export async function resetEvents(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as FullRowWindow).__resetEvents?.());
}

export async function events(page: Page): Promise<NormalizedEvent[]> {
  await settle(page);
  return page.evaluate(() => (window as unknown as FullRowWindow).__events ?? []);
}

export async function eventTypes(page: Page): Promise<string[]> {
  return (await events(page)).map(event => event.type);
}

export async function rowData(page: Page): Promise<Record<string, unknown>[]> {
  return page.evaluate(() => {
    const rows = (window as unknown as FullRowWindow).__rows ?? [];
    return JSON.parse(JSON.stringify(rows)) as Record<string, unknown>[];
  });
}

export async function pinnedRowData(page: Page, side: SideName): Promise<{
  top: Record<string, unknown>[];
  bottom: Record<string, unknown>[];
}> {
  return page.evaluate(dialect => {
    const w = window as unknown as FullRowWindow;
    if (dialect === 'ref') {
      const api = w.__api as { getGridOption?(name: string): unknown } | undefined;
      return {
        top: JSON.parse(JSON.stringify(api?.getGridOption?.('pinnedTopRowData') ?? [])) as Record<string, unknown>[],
        bottom: JSON.parse(JSON.stringify(api?.getGridOption?.('pinnedBottomRowData') ?? [])) as Record<string, unknown>[],
      };
    }
    return {
      top: JSON.parse(JSON.stringify(w.__pinnedTopRows ?? [])) as Record<string, unknown>[],
      bottom: JSON.parse(JSON.stringify(w.__pinnedBottomRows ?? [])) as Record<string, unknown>[],
    };
  }, side);
}

function startParams(target: CellTarget & { key?: string }): Record<string, unknown> {
  return {
    rowIndex: target.rowIndex, colKey: target.colId,
    ...(target.rowPinned ? { rowPinned: target.rowPinned } : {}),
    ...(target.key !== undefined ? { key: target.key } : {}),
  };
}

export async function startEditingCell(page: Page, target: CellTarget & { key?: string }): Promise<unknown> {
  const result = await page.evaluate(params =>
    (window as unknown as FullRowWindow).__api?.startEditingCell(params), startParams(target));
  // v37 dispatches the start lifecycle events on a later task; wait them out
  // so the next resetEvents() cannot race and keep a stale start in the queue.
  await waitForStarted(page);
  return result;
}

// A refused start (no editable column) never fires rowEditingStarted; callers
// assert the refusal instead of waiting on it.
export async function tryStartEditingCell(page: Page, target: CellTarget): Promise<unknown> {
  return page.evaluate(params =>
    (window as unknown as FullRowWindow).__api?.startEditingCell(params), startParams(target));
}

export const updateGridOptions = (page: Page, options: Record<string, unknown>): Promise<void> =>
  page.evaluate(opts => (window as unknown as FullRowWindow).__api?.updateGridOptions?.(opts), options);

export const destroyGrid = (page: Page): Promise<void> =>
  page.evaluate(() => (window as unknown as FullRowWindow).__api?.destroy?.());

// Largest mounted body row index per dialect; virtualization hides the rest.
export async function mountedMaxBody(page: Page, side: SideName): Promise<number> {
  return page.evaluate(dialect => {
    const selector = dialect === 'ref' ? '#grid .ag-row[row-index]' : '#grid .og-body .og-row[data-og-row-index]';
    const attr = dialect === 'ref' ? 'row-index' : 'data-og-row-index';
    const rows = [...document.querySelectorAll(selector)] as HTMLElement[];
    return Math.max(...rows.map(row => Number(row.getAttribute(attr))).filter(Number.isFinite));
  }, side);
}

// Dispatch a Chrome-style IME sequence: the composing input event fires before
// compositionend, which is when the committed text must reach React state.
export async function composeIme(page: Page, selector: string, text: string): Promise<void> {
  await page.locator(selector).first().focus();
  await page.evaluate(({ sel, value }) => {
    const el = document.querySelector(sel) as HTMLInputElement;
    el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: value }));
  }, { sel: selector, value: text });
}

async function waitForStarted(page: Page): Promise<void> {
  await page.waitForFunction(
    () => (window as unknown as FullRowWindow).__events?.some(event => event.type === 'rowEditingStarted') === true,
    null, { timeout: 2000 },
  );
}

// Keys that must reach the editor input itself: on v37 an Enter landing on the
// cell DIV while the editor is still mounting starts a second session instead
// of committing the open one.
export async function pressInEditor(page: Page, side: SideName, key: string): Promise<void> {
  await page.locator(SIDE_CONFIG[side].editorInput).first().press(key);
}

// Locates the editor instance rendered inside a specific cell. Column order in
// the DOM is not a safe proxy once a session spans pinned and body containers.
export function editorInCell(page: Page, side: SideName, target: CellTarget) {
  return page.locator(SIDE_CONFIG[side].editorAt(target)).first();
}

export const editorInCellSelector = (side: SideName, target: CellTarget): string =>
  SIDE_CONFIG[side].editorAt(target);

// v37 tears editor DOM down on a later task after Escape. Starting a new API
// session before that settles leaves the reference grid with start events but
// no mounted editors; gate sequences must wait the teardown out.
export async function waitForEditorsClosed(page: Page, side: SideName): Promise<void> {
  await page.waitForFunction(dialect => {
    const selector = dialect === 'ref' ? '.ag-cell-inline-editing input' : '.og-row-cell-editor';
    return document.querySelectorAll(selector).length === 0;
  }, side, { timeout: 2000 });
}

export const stopEditing = (page: Page, cancel = false): Promise<void> =>
  page.evaluate(flag => (window as unknown as FullRowWindow).__api?.stopEditing(flag), cancel);

export const clickCell = (page: Page, side: SideName, target: CellTarget): Promise<void> =>
  page.locator(SIDE_CONFIG[side].cell(target)).first().click();

export async function dblclickCell(page: Page, side: SideName, target: CellTarget): Promise<void> {
  await page.locator(SIDE_CONFIG[side].cell(target)).first().dblclick();
  await waitForStarted(page);
}

// Refused gestures (zero editable columns) never fire rowEditingStarted, so the
// standard wait would time out.
export const dblclickCellDontWait = (page: Page, side: SideName, target: CellTarget): Promise<void> =>
  page.locator(SIDE_CONFIG[side].cell(target)).first().dblclick();

export async function clickHeader(page: Page, side: SideName, colId: string): Promise<void> {
  await page.locator(SIDE_CONFIG[side].header(colId)).first().click();
}

export async function editorCount(page: Page, side: SideName): Promise<number> {
  return page.locator(SIDE_CONFIG[side].editorInput).count();
}

export async function firstEditor(page: Page, side: SideName) {
  const input = page.locator(SIDE_CONFIG[side].editorInput).first();
  await expect(input).toBeVisible();
  return input;
}

// Dialect-agnostic active-element projection so focus behavior compares
// across the ag- and og- DOM without leaking vendor class names into the
// equality assertions.
export async function focusInfo(page: Page): Promise<FocusInfo> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) {
      return { tag: 'BODY', col: null, header: false, rowPinned: null, rowIndex: null };
    }
    const cell = el.closest?.('[col-id],[data-og-col-id]');
    const col = cell
      ? cell.getAttribute('col-id') ?? cell.getAttribute('data-og-col-id')
      : null;
    const header = el.classList?.contains('ag-header-cell') === true
      || el.classList?.contains('og-header-cell') === true;
    const rowEl = el.closest?.('.ag-row, .og-row, .og-row-pinned') as HTMLElement | null;
    let rowPinned: FocusInfo['rowPinned'] = null;
    let rowIndex: number | null = null;
    const agIndex = rowEl?.getAttribute('row-index');
    if (agIndex !== null && agIndex !== undefined) {
      if (agIndex.startsWith('t-')) { rowPinned = 'top'; rowIndex = Number(agIndex.slice(2)); }
      else if (agIndex.startsWith('b-')) { rowPinned = 'bottom'; rowIndex = Number(agIndex.slice(2)); }
      else rowIndex = Number(agIndex);
    }
    const ogPinned = rowEl?.getAttribute('data-og-pinned-row');
    if (ogPinned) {
      rowPinned = ogPinned as 'top' | 'bottom';
      rowIndex = Number(rowEl?.getAttribute('data-og-pinned-row-index'));
    } else {
      const ogIndex = rowEl?.getAttribute('data-og-row-index');
      if (ogIndex !== null && ogIndex !== undefined) rowIndex = Number(ogIndex);
    }
    return { tag: el.tagName.toLowerCase(), col, header, rowPinned, rowIndex };
  });
}

// Dataset anchors (shared batchRows): r0 Ada/London/10, r2 Cyd/Rome/30,
// r6 (r7) missing the city key, r7 (r8) city:null. Editable editors per
// session: name, city, score, upper (id is editable:false; upper has no field).
export const R0_NAME: CellTarget = { rowIndex: 0, colId: 'name' };
export const R0_ID: CellTarget = { rowIndex: 0, colId: 'id' };
export const R0_SCORE: CellTarget = { rowIndex: 0, colId: 'score' };
export const R2_CITY: CellTarget = { rowIndex: 2, colId: 'city' };
export const R6_CITY: CellTarget = { rowIndex: 6, colId: 'city' };
export const PINNED_TOP_NAME: CellTarget = { rowIndex: 0, colId: 'name', rowPinned: 'top' };
export const PINNED_TOP_CITY: CellTarget = { rowIndex: 0, colId: 'city', rowPinned: 'top' };
export const PINNED_BOTTOM_CITY: CellTarget = { rowIndex: 0, colId: 'city', rowPinned: 'bottom' };

type ShapeKey = 'value' | 'oldValue' | 'newValue' | 'newRawValue' | 'source';

// JSON erases undefined and cannot see absent keys; the own-key census keeps
// all three states distinct so value drift fails the differential assertions.
function shapedValue(event: NormalizedEvent, key: ShapeKey): unknown {
  if (!event.own[key]) return '__absent__';
  return event[key] === undefined ? '__undef__' : event[key];
}

export const typeShape = (list: NormalizedEvent[]) => list.map(event => ({
  type: event.type,
  rowIndex: event.rowIndex ?? null,
  columnId: event.columnId ?? null,
  rowPinned: event.rowPinned,
  valueChanged: event.valueChanged ?? null,
  value: shapedValue(event, 'value'),
  oldValue: shapedValue(event, 'oldValue'),
  newValue: shapedValue(event, 'newValue'),
  newRawValue: shapedValue(event, 'newRawValue'),
  source: shapedValue(event, 'source'),
  own: event.own,
}));

export async function snapshot(page: Page) {
  return { types: await eventTypes(page), events: typeShape(await events(page)) };
}
