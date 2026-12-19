import { expect, type Page } from '@playwright/test';
import type { RichWindow } from './rich-instrumentation';

export const REFERENCE_URL = '/reference/rich-select.html';
export const OPENGRID_URL = '/opengrid/#/rich-select';

export type SideName = 'ref' | 'og';

export interface RichEvent {
  type: string;
  rowIndex?: number;
  columnId?: string;
  value?: unknown;
  oldValue?: unknown;
  newValue?: unknown;
  valueChanged?: boolean;
}

interface SideConfig {
  url: string;
  readySelector: string;
  cell(rowIndex: number, colId: string): string;
  editorRoot: string;
  listContainer: string;
  listScroller: string;
  option: string;
  status: string;
  typingInput: string;
}

// Owner-prefix-agnostic selectors; ag- tokens appear only in test code.
const SIDE_CONFIG: Record<SideName, SideConfig> = {
  ref: {
    url: REFERENCE_URL,
    readySelector: '#grid .ag-row',
    cell: (rowIndex, colId) =>
      `#grid .ag-row[row-index="${rowIndex}"] .ag-cell[col-id="${colId}"]`,
    // The pagination control is a permanent ag-select; only the in-cell editor
    // carries ag-cell-editor, so scope the root to it.
    editorRoot: '#grid .ag-cell-editor.ag-rich-select, #grid .ag-cell-editor.ag-select',
    listContainer: '[id^="ag-rich-select-list-"], .ag-select-list',
    listScroller: '.ag-rich-select-list.ag-virtual-list-viewport, .ag-select-list',
    option: '.ag-rich-select-list [role="option"], .ag-select-list [role="option"]',
    status: '.ag-loading-text',
    typingInput: '.ag-rich-select input.ag-input-field-input',
  },
  og: {
    url: OPENGRID_URL,
    readySelector: '#grid .og-row',
    cell: (rowIndex, colId) =>
      `#grid .og-row[data-og-row-index="${rowIndex}"] .og-cell[data-og-col-id="${colId}"]`,
    editorRoot: '.og-rich-select',
    listContainer: '.og-rich-list',
    listScroller: '.og-rich-list',
    option: '.og-rich-option',
    status: '.og-rich-status',
    typingInput: '.og-rich-input',
  },
};

export interface ComboTrace {
  tag: string;
  expanded: string | null;
  controls: string | null;
  active: string | null;
  label: string | null;
  placeholder: string | null;
  value: string | null;
}

export interface OptionTrace {
  text: string;
  posinset: number | null;
  setsize: number | null;
  selected: boolean;
  active: boolean;
}

// The ref root is a comma list; :is() makes descendant combinators bind
// every branch instead of only the last one.
function root(side: SideName): string {
  return `:is(${SIDE_CONFIG[side].editorRoot})`;
}

// v37 dispatches lifecycle events on a later task than the DOM unmount, so an
// immediate read races the dispatch; poll until the list stays length-stable.
async function settle(page: Page): Promise<void> {
  const deadline = Date.now() + 2000;
  let last = -1;
  let stableRounds = 0;
  while (Date.now() < deadline) {
    const length = await page.evaluate(() => (window as unknown as RichWindow).__events?.length ?? 0);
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

export async function events(page: Page): Promise<RichEvent[]> {
  await settle(page);
  return page.evaluate(() => {
    const list = (window as unknown as RichWindow).__events ?? [];
    return JSON.parse(JSON.stringify(list)) as RichEvent[];
  });
}

export async function openPage(page: Page, side: SideName): Promise<void> {
  await page.goto(SIDE_CONFIG[side].url);
  await page.waitForFunction(
    () => (window as unknown as RichWindow).__richReady === true,
  );
  await expect(page.locator(SIDE_CONFIG[side].readySelector).first()).toBeVisible();
}

// Columns pushed to the far right of the fixture sit outside the default
// viewport: the reference grid's scroll-into-view on edit start fires the
// bodyScroll listener that closes the just-opened picker. Pre-scrolling keeps
// the degradation gates independent of that popup positioning side effect.
export async function scrollCellIntoView(
  page: Page,
  side: SideName,
  rowIndex: number,
  colId: string,
): Promise<void> {
  const selector = SIDE_CONFIG[side].cell(rowIndex, colId);
  // Both grids virtualize off-screen columns: page in overlapping half-
  // viewport steps with settle pauses so each slice can mount the target.
  for (let step = 0; step < 12; step += 1) {
    if (await page.locator(selector).count()) break;
    const moved = await page.evaluate(() => {
      const scroller = document.querySelector('.og-scroll')
        ?? document.querySelector('.ag-grid-viewport');
      if (!scroller) return false;
      const before = scroller.scrollLeft;
      const max = scroller.scrollWidth - scroller.clientWidth;
      scroller.scrollLeft = Math.min(max, before + Math.floor(scroller.clientWidth / 2));
      return scroller.scrollLeft !== before;
    });
    if (!moved) break;
    await page.waitForTimeout(60);
  }
  await page.evaluate((cellSelector) => {
    document.querySelector(cellSelector)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, selector);
  // The reference re-emits scroll work for a frame or two after the native
  // scroll; editing early makes the bodyScroll listener close the popup.
  await page.waitForFunction((cellSelector) => {
    const el = document.querySelector(cellSelector);
    if (!el) return false;
    const scroller = el.closest(
      '.ag-body-viewport, .ag-center-cols-viewport, .ag-grid-viewport, .og-scroll',
    );
    const bounds = (scroller ?? document.documentElement).getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    return rect.left >= bounds.left && rect.right <= bounds.right
      && rect.top >= bounds.top && rect.bottom <= bounds.bottom;
  }, selector);
  await page.waitForTimeout(50);
}

export async function startEdit(
  page: Page,
  side: SideName,
  rowIndex: number,
  colKey: string, key?: string,
  readiness: { allowEmpty?: boolean } = {},
): Promise<void> {
  await page.evaluate((params) => {
    (window as unknown as RichWindow).__api?.startEditingCell(params);
  }, { rowIndex, colKey, ...(key ? { key } : {}) });
  await expect(page.locator(root(side))).toBeVisible();
  // v37 commits the editor in two frames: root+combobox first, the seeded
  // highlight and rows (or the idle async container) ~10ms later. Plain
  // pickers stay collapsed on a DIV combobox and are ready at frame one.
  await expect.poll(
    () => page.evaluate(([rootSel, allowEmpty]) => {
      const combo = document
        .querySelector(rootSel)
        ?.querySelector('[role="combobox"]');
      if (!combo) return false;
      const expanded = combo.getAttribute('aria-expanded');
      if (expanded === 'false') return combo.tagName === 'DIV';
      if (expanded !== 'true') return false;
      const controls = combo.getAttribute('aria-controls');
      if (!controls || !document.getElementById(controls)) return false;
      const activeId = combo.getAttribute('aria-activedescendant');
      if (activeId) return !!document.getElementById(activeId);
      // No active descendant means readiness only in a genuine empty-picker
      // phase: the INPUT async idle state, or an opted-in empty DIV picker.
      // Populated DIV pickers must wait for the seeded highlight.
      if (combo.tagName !== 'INPUT' && !allowEmpty) return false;
      return document.getElementById(controls)?.getAttribute('role') === 'presentation';
    }, [root(side), readiness.allowEmpty === true]),
    { timeout: 2000, intervals: [10, 20, 50] },
  ).toBe(true);
}

export async function editorCount(page: Page, side: SideName): Promise<number> {
  return page.locator(root(side)).count();
}

export async function resetEvents(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as RichWindow).__resetEvents?.());
}

export function comboboxLocator(page: Page, side: SideName) {
  return page.locator(`${root(side)} [role="combobox"]`).first();
}

export async function comboTrace(page: Page, side: SideName): Promise<ComboTrace> {
  const combo = comboboxLocator(page, side);
  return combo.evaluate((el) => {
    const input = el as HTMLElement;
    return {
      tag: input.tagName.toLowerCase(),
      expanded: input.getAttribute('aria-expanded'),
      controls: input.getAttribute('aria-controls'),
      active: input.getAttribute('aria-activedescendant'),
      label: input.getAttribute('aria-label'),
      placeholder: input.getAttribute('placeholder'),
      value: input instanceof HTMLInputElement ? input.value : null,
    };
  });
}

export async function containerTrace(
  page: Page, side: SideName,
): Promise<{ role: string | null; clientHeight: number; optionCount: number }> {
  const container = page.locator(SIDE_CONFIG[side].listContainer).first();
  if (await container.count() === 0) return { role: null, clientHeight: 0, optionCount: 0 };
  return container.evaluate((el) => ({
    role: el.getAttribute('role'),
    clientHeight: el.clientHeight,
    optionCount: el.querySelectorAll('[role="option"]').length,
  }));
}

// v37 rich-select rows carry no active class; both sides publish the
// highlight solely via combobox aria-activedescendant, so id equality is the
// only uniform signal.
export async function activeDescendantId(page: Page, side: SideName): Promise<string | null> {
  return page.evaluate((rootSel) => {
    const combo = document
      .querySelector(rootSel)
      ?.querySelector('[role="combobox"]');
    return combo?.getAttribute('aria-activedescendant') ?? null;
  }, root(side));
}

export async function optionTraces(page: Page, side: SideName): Promise<OptionTrace[]> {
  const activeId = await activeDescendantId(page, side);
  return page.locator(SIDE_CONFIG[side].option).evaluateAll((nodes, id) => nodes.map((node) => {
    const el = node as HTMLElement;
    return {
      text: el.textContent?.trim() ?? '',
      posinset: el.getAttribute('aria-posinset') ? Number(el.getAttribute('aria-posinset')) : null,
      setsize: el.getAttribute('aria-setsize') ? Number(el.getAttribute('aria-setsize')) : null,
      selected: el.getAttribute('aria-selected') === 'true',
      active: el.id === id,
    };
  }), activeId);
}

export async function activeOptionTrace(
  page: Page, side: SideName,
): Promise<OptionTrace | null> {
  // Virtual rows recycle between the activedescendant read and node lookup
  // under load; re-read both until the pointed row is actually mounted. A
  // pointer that never resolves is a dangling-ARIA defect, not an empty
  // highlight: throw instead of letting toBeNull() gates pass false-green.
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    const id = await activeDescendantId(page, side);
    const trace = id ? await page.evaluate((activeId) => {
      const element = document.getElementById(activeId);
      if (!element) return null;
      return {
        text: element.textContent?.trim() ?? '',
        posinset: element.getAttribute('aria-posinset') ? Number(element.getAttribute('aria-posinset')) : null,
        setsize: element.getAttribute('aria-setsize') ? Number(element.getAttribute('aria-setsize')) : null,
        selected: element.getAttribute('aria-selected') === 'true',
        active: true,
      };
    }, id) : null;
    if (trace || !id) return trace;
    await page.waitForTimeout(20);
  }
  throw new Error('aria-activedescendant stayed pointed at an unmounted node');
}

// v37 keeps state text in an ag-hidden wrapper until a search settles; the og
// renderer simply does not mount the status row while idle.
export async function visibleStatuses(page: Page, side: SideName): Promise<string[]> {
  const texts = await page.locator(SIDE_CONFIG[side].status).evaluateAll((nodes) =>
    nodes
      .filter((node) => !(node as HTMLElement).closest('.ag-hidden'))
      .map((node) => (node as HTMLElement).textContent?.trim() ?? ''));
  return [...new Set(texts.filter(Boolean))];
}

export async function inputSelection(
  page: Page, side: SideName,
): Promise<{ value: string; placeholder: string | null; start: number | null; end: number | null }> {
  return page.locator(SIDE_CONFIG[side].typingInput).first().evaluate((el) => {
    const input = el as HTMLInputElement;
    return {
      value: input.value,
      placeholder: input.getAttribute('placeholder'),
      start: input.selectionStart,
      end: input.selectionEnd,
    };
  });
}

export async function optionClientHeights(page: Page, side: SideName): Promise<number[]> {
  return page.locator(SIDE_CONFIG[side].option).evaluateAll(
    (nodes) => nodes.map((node) => (node as HTMLElement).clientHeight),
  );
}

export async function clickCell(page: Page, side: SideName, rowIndex: number, colId: string): Promise<void> {
  await page.locator(SIDE_CONFIG[side].cell(rowIndex, colId)).first().click();
}

export async function clickOption(page: Page, side: SideName, index: number): Promise<void> {
  await page.locator(SIDE_CONFIG[side].option).nth(index).click();
}

export async function setListScrollTop(page: Page, side: SideName, scrollTop: number): Promise<void> {
  // The reference listbox is a non-scrolling inner node; target its viewport
  // ancestor or the reference side silently no-ops and the gate goes false-green.
  await page.locator(SIDE_CONFIG[side].listScroller).first().evaluate(
    (el, top) => { (el as HTMLElement).scrollTop = top; }, scrollTop);
}

export async function listScrollTop(page: Page, side: SideName): Promise<number> {
  return page.locator(SIDE_CONFIG[side].listScroller).first()
    .evaluate((el) => (el as HTMLElement).scrollTop);
}

export async function cellText(
  page: Page, side: SideName, rowIndex: number, colId: string,
): Promise<string | null> {
  return page.locator(SIDE_CONFIG[side].cell(rowIndex, colId)).first().textContent();
}
