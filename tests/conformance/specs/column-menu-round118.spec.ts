import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { Side } from './column-menu-driver';
import { setupRound105, type ColumnDef, type RowData } from './round105-keyboard-driver';

interface Sample {
  keys: string[];
  type: string;
  col: string | null;
  hasApi: boolean;
  contextVer: unknown;
  ePopupTag: string | null;
  ePopupRole: string | null;
  connected: boolean;
  hasMenuInside: boolean;
  source: string;
  mouseEvent: string;
  rowNode: string;
}

interface Trace {
  pp: Sample[];
  vis: Array<{ visible: boolean; col: string | null }>;
  tagged: number;
}

interface Round118Window extends Window {
  __api: {
    updateGridOptions(options: Record<string, unknown>): void;
    showColumnMenu(colId: string): void;
  };
  __pp: Sample[];
  __vis: Trace['vis'];
}

const leaf = (colId: string): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 120, sortable: true,
});
const rows: RowData[] = Array.from({ length: 4 }, (_, index) => ({
  id: `r${index}`, a: `a${index}`, b: `b${index}`, c: `c${index}`,
}));

function header(page: Page): Locator {
  return page.locator(
    '[role="columnheader"][col-id="b"], [role="columnheader"][data-og-col-id="b"]',
  ).first();
}

function menuItem(page: Page, text: string): Locator {
  return page.locator('[role="menuitem"]', { hasText: text }).first();
}

async function wait(page: Page, ms = 180): Promise<void> {
  await page.waitForTimeout(ms);
}

async function setup(page: Page, side: Side): Promise<void> {
  await setupRound105(page, side, [leaf('a'), leaf('b'), leaf('c')], rows);
}

async function installEvents(page: Page, custom = false): Promise<void> {
  await page.evaluate((useCustom) => {
    const w = window as unknown as Round118Window;
    w.__pp = [];
    w.__vis = [];
    w.__api.updateGridOptions({
      context: { ver: 1 },
      ...(useCustom ? {
        getColumnMenuItems: () => [
          { name: 'Item 0', action: () => undefined },
          {
            name: 'L1',
            subMenu: [{ name: 'L2', subMenu: [{ name: 'Leaf', action: () => undefined }] }],
          },
          {
            name: 'SubAllDis',
            subMenu: [{ name: 'D1', disabled: true }, { name: 'D2', disabled: true }],
          },
          { name: 'SubEmpty', subMenu: [] },
          { name: 'SubClick', subMenu: [{ name: 'Child 1' }] },
        ],
      } : {}),
      onColumnMenuVisibleChanged: (event: {
        visible: boolean;
        column?: { getColId?(): string } | null;
      }) => {
        w.__vis.push({ visible: event.visible, col: event.column?.getColId?.() ?? null });
      },
      postProcessPopup: (params: {
        api: unknown;
        type: string;
        column?: { getColId?(): string } | null;
        context?: { ver?: number };
        ePopup: HTMLElement;
        eventSource?: HTMLElement | null;
        mouseEvent?: MouseEvent | null;
        rowNode?: null;
      }) => {
        if (params.type === 'subMenu') {
          params.ePopup.setAttribute('data-r118-submenu', '');
        }
        const source = params.eventSource;
        const menu = params.ePopup.getAttribute('role') === 'menu'
          ? params.ePopup
          : params.ePopup.querySelector('[role="menu"]');
        w.__pp.push({
          keys: Object.keys(params).sort(),
          type: params.type,
          col: params.column?.getColId?.() ?? null,
          hasApi: params.api === w.__api,
          contextVer: params.context?.ver,
          ePopupTag: params.ePopup.tagName.toLowerCase(),
          ePopupRole: params.ePopup.getAttribute('role'),
          connected: params.ePopup.isConnected,
          hasMenuInside: Boolean(menu),
          source: source ? `${source.getAttribute('role')}:${(source.textContent ?? '').replace(/▶/g, '').trim()}` : 'null',
          mouseEvent: params.mouseEvent === null ? 'null' : params.mouseEvent?.type ?? 'undefined',
          rowNode: params.rowNode === null ? 'null' : String(params.rowNode),
        });
      },
    });
  }, custom);
  await wait(page);
}

async function drain(page: Page): Promise<Trace> {
  return page.evaluate(() => {
    const w = window as unknown as Round118Window;
    const trace = {
      pp: w.__pp.slice(),
      vis: w.__vis.slice(),
      tagged: document.querySelectorAll('[data-r118-submenu]').length,
    };
    w.__pp = [];
    w.__vis = [];
    return trace;
  });
}

async function openByApi(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as Round118Window).__api.showColumnMenu('b'));
  await wait(page);
  await drain(page);
}

function expectSubmenu(trace: Trace, source: string, mouseEvent = 'undefined'): void {
  expect(trace.pp).toHaveLength(1);
  expect(trace.pp[0]).toMatchObject({
    type: 'subMenu', col: 'b', hasApi: true, rowNode: 'null',
    ePopupTag: 'div', ePopupRole: 'presentation', connected: true, hasMenuInside: true,
    source: `menuitem:${source}`, mouseEvent,
  });
  expect(trace.pp[0]!.keys).toEqual([
    'api', 'column', 'context', 'ePopup', 'eventSource', 'mouseEvent',
    'rowNode', 'tooltipLocation', 'tooltipPosition', 'type',
  ]);
  expect(trace.vis).toEqual([]);
}

test.describe('M7 round-118 submenu postProcessPopup', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`built-in hover and keyboard opens report live submenu DOM (${side})`, async ({ page }) => {
      await setup(page, side);
      await installEvents(page);
      await openByApi(page);
      await page.evaluate(() => {
        (window as unknown as Round118Window).__api.updateGridOptions({ context: { ver: 2 } });
      });

      await menuItem(page, 'Pin Column').hover();
      await wait(page, 450);
      const hovered = await drain(page);
      expectSubmenu(hovered, 'Pin Column');
      expect(hovered.pp[0]!.contextVer).toBe(2);
      expect(hovered.tagged).toBe(1);

      await page.keyboard.press('ArrowRight');
      await wait(page);
      expectSubmenu(await drain(page), 'Pin Column');

      await page.keyboard.press('ArrowLeft');
      await wait(page);
      await page.keyboard.press('ArrowRight');
      await wait(page);
      expectSubmenu(await drain(page), 'Pin Column');

      await page.keyboard.press('Escape');
      await wait(page);
      await page.keyboard.press('Enter');
      await wait(page);
      expectSubmenu(await drain(page), 'Pin Column');
    });

    test(`fast pointer click supplies the native click event (${side})`, async ({ page }) => {
      await setup(page, side);
      await installEvents(page, true);
      await header(page).click({ button: 'right' });
      await wait(page);
      await drain(page);

      await menuItem(page, 'SubClick').click();
      await wait(page, 150);
      expectSubmenu(await drain(page), 'SubClick', 'click');
    });

    test(`nested, disabled and empty submenus each report their parent (${side})`, async ({ page }) => {
      await setup(page, side);
      await installEvents(page, true);
      await openByApi(page);

      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowRight');
      await wait(page);
      expectSubmenu(await drain(page), 'L1');
      await page.keyboard.press('ArrowRight');
      await wait(page);
      expectSubmenu(await drain(page), 'L2');

      await page.keyboard.press('Escape');
      await wait(page);
      await page.keyboard.press('Escape');
      await wait(page);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowRight');
      await wait(page);
      expectSubmenu(await drain(page), 'SubAllDis');

      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowRight');
      await wait(page);
      expectSubmenu(await drain(page), 'SubEmpty');
    });
  }
});
