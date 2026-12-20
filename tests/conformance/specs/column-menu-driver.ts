import type { Page } from '@playwright/test';

export type Side = 'reference' | 'opengrid';

const URLS: Record<Side, string> = {
  reference: '/reference/column-menu.html',
  opengrid: '/opengrid/#/column-menu',
};

export interface MenuItemTrace {
  text: string;
  role: string | null;
  disabled: boolean;
  checked: string | null;
  hasPopup: string | null;
}

export interface TreeItemTrace {
  label: string;
  level: number | null;
  checked: string | null;
  expanded: string | null;
}

interface MenuWindow {
  __api: {
    showColumnMenu(key: string): void;
    hidePopupMenu(): void;
    showColumnChooser(params?: unknown): void;
    hideColumnChooser(): void;
    applyColumnState(params: { state: Array<Record<string, unknown>>; applyOrder?: boolean }): void;
    getColumnState(): Array<{ colId: string; sort?: string | null; hide?: boolean }>;
    setColumnsVisible(keys: string[], visible: boolean): void;
  };
  __events: Array<Record<string, unknown>>;
  __popupOrder: string[];
  __resetEvents(): void;
  __postProcessCalls: Array<Record<string, unknown>>;
  __columnMenuReady: boolean;
  __showSuppressedChooser(): unknown;
  __showFlatChooser(): unknown;
}

export async function gotoSide(page: Page, side: Side): Promise<void> {
  await page.goto(URLS[side]);
  await page.waitForFunction(() => (window as unknown as { __columnMenuReady?: boolean }).__columnMenuReady === true);
  await page.waitForTimeout(150);
}

export async function api(page: Page): Promise<MenuWindow['__api']> {
  return page.evaluate(() => (window as unknown as MenuWindow).__api);
}

export async function resetEvents(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as MenuWindow).__resetEvents());
}

export async function events(page: Page): Promise<Array<Record<string, unknown>>> {
  return page.evaluate(() => (window as unknown as MenuWindow).__events);
}

export async function popupOrder(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as MenuWindow).__popupOrder);
}

export async function activeElementTrace(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    const item = el?.closest('[role="menuitem"], [role="menuitemradio"], [role="treeitem"]');
    const textPart = item?.querySelector('.og-menu-option-text, .ag-menu-option-text');
    return {
      tag: el?.tagName ?? null,
      role: el?.getAttribute('role') ?? item?.getAttribute('role') ?? null,
      text: (textPart?.textContent ?? item?.textContent ?? el?.textContent ?? '')
        .replace(/\s+/g, ' ').trim().slice(0, 80),
      colId: el?.getAttribute('data-og-col-id') ?? el?.getAttribute('col-id')
        ?? el?.closest('[data-og-col-id], [col-id]')?.getAttribute('data-og-col-id')
        ?? el?.closest('[col-id]')?.getAttribute('col-id')
        ?? null,
      inMenu: el?.closest('[role="menu"]') !== null,
      inDialog: el?.closest('[role="dialog"]') !== null,
    };
  });
}

export async function postProcessCalls(page: Page): Promise<Array<Record<string, unknown>>> {
  return page.evaluate(() => (window as unknown as MenuWindow).__postProcessCalls);
}

export async function openMenu(page: Page, colId: string): Promise<void> {
  await page.evaluate((key) => {
    (window as unknown as MenuWindow).__api.showColumnMenu(key);
  }, colId);
  await page.waitForSelector('[role="menu"]', { state: 'visible' });
  // Back-to-back api opens need the first popup attached before the next
  // call, otherwise the reference treats the second as a no-op.
  await page.waitForTimeout(200);
}

// DOM-level presence rather than locator.count(): a count call scheduled
// after a same-test navigation can reject during teardown ("Test ended")
// on Playwright 1.65 even though its value resolved; the DOM query carries
// the same semantic contract without the locator zone.
export async function menuPresent(page: Page): Promise<boolean> {
  return page.evaluate(() => document.querySelectorAll('[role="menu"]').length > 0);
}

// Semantic, class-agnostic read: roles/labels/state are the parity contract;
// vendor and clean-room class names deliberately differ.
export async function menuItemsTrace(page: Page): Promise<MenuItemTrace[]> {
  return page.evaluate(() => {
    const menu = document.querySelector('[role="menu"]');
    if (!menu) return [];
    return Array.from(menu.querySelectorAll('[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]'))
      .map((el) => {
        const textPart = el.querySelector('.og-menu-option-text, .ag-menu-option-text');
        return {
          text: (textPart?.textContent ?? el.textContent ?? '').replace(/\s+/g, ' ').trim(),
          role: el.getAttribute('role'),
          disabled: el.getAttribute('aria-disabled') === 'true'
            || el.classList.contains(Array.from(el.classList).find(c => c.includes('disabled')) ?? ''),
          checked: el.getAttribute('aria-checked'),
          hasPopup: el.getAttribute('aria-haspopup'),
        };
      });
  });
}

export async function dividerCount(page: Page): Promise<number> {
  return page.evaluate(() => {
    const menu = document.querySelector('[role="menu"]');
    if (!menu) return 0;
    // Outer separator wrappers only; the reference nests four
    // *-separator-part divs inside each wrapper.
    return menu.querySelectorAll('[class$="menu-separator"]').length;
  });
}

export async function chooserTreeTrace(page: Page): Promise<TreeItemTrace[]> {
  return page.evaluate(() => {
    const dlg = document.querySelector('[role="dialog"][aria-label="Choose Columns"]');
    if (!dlg) return [];
    return Array.from(dlg.querySelectorAll('[role="treeitem"]')).map((el) => ({
      label: el.getAttribute('aria-label') ?? (el.textContent ?? '').trim(),
      level: el.getAttribute('aria-level') !== null ? Number(el.getAttribute('aria-level')) : null,
      checked: el.getAttribute('aria-checked'),
      expanded: el.getAttribute('aria-expanded'),
    }));
  });
}

export async function chooserVisibleRows(page: Page): Promise<number> {
  return page.evaluate(() => {
    const dlg = document.querySelector('[role="dialog"][aria-label="Choose Columns"]');
    if (!dlg) return 0;
    return Array.from(dlg.querySelectorAll('[role="treeitem"]')).filter((el) => el.offsetParent !== null).length;
  });
}

export async function noMatchesState(page: Page): Promise<{ present: boolean; display: string }> {
  return page.evaluate(() => {
    const dlg = document.querySelector('[role="dialog"][aria-label="Choose Columns"]');
    const node = dlg
      ? Array.from(dlg.querySelectorAll('*')).find((el) =>
        el.children.length === 0 && /no matches/i.test(el.textContent ?? ''))
      : undefined;
    return {
      present: node !== undefined,
      display: node ? getComputedStyle(node).display : 'absent',
    };
  });
}

// Effective visibility of a chooser control. The reference hides ancestor
// wrappers (.ag-hidden) while the labeled input itself keeps its own
// display, so offsetParent on the labeled node is the comparable signal.
export async function widgetState(
  page: Page,
  ariaLabel: string,
): Promise<{ exists: boolean; hidden: boolean; ariaHidden: string | null }> {
  return page.evaluate((arg) => {
    const dlg = document.querySelector(arg.selector);
    const el = dlg?.querySelector(`[aria-label="${arg.label}"]`) ?? null;
    if (!el) return { exists: false, hidden: true, ariaHidden: null };
    return {
      exists: true,
      hidden: el.offsetParent === null,
      ariaHidden: el.closest('[aria-hidden]')?.getAttribute('aria-hidden') ?? el.getAttribute('aria-hidden'),
    };
  }, { selector: '[role="dialog"][aria-label="Choose Columns"]', label: ariaLabel });
}
