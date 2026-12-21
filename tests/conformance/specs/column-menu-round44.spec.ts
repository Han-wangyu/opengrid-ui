import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

type Def = Record<string, unknown>;
interface RowState {
  label: string | null;
  checked: string | null;
  expanded: string | null;
}
interface MenuEvent { visible?: boolean; key?: string; switchingTab?: boolean }
interface Api {
  setGridOption(key: string, value: unknown): void;
  getColumnState(): Array<{ colId: string; hide?: boolean }>;
  showColumnChooser(params?: unknown): void;
  hideColumnChooser(): void;
  setColumnsVisible(keys: string[], visible: boolean): void;
  addEventListener(type: string, listener: (event: {
    visible?: boolean;
    key?: string;
    switchingTab?: boolean;
    columns?: Array<{ getColId(): string }>;
  }) => void): void;
}
interface GridWindow extends Window {
  __api: Api;
  __menuEvents: MenuEvent[];
  __order: string[];
}

const a = { colId: 'a', headerName: 'Alpha' };
const b = { colId: 'b', headerName: 'Beta' };

async function load(page: Page, side: Side, defs: Def[]): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.waitForFunction(() => Boolean((window as unknown as GridWindow).__api));
  await page.evaluate(options => {
    const win = window as unknown as GridWindow;
    win.__menuEvents = [];
    win.__order = [];
    win.__api.addEventListener('columnMenuVisibleChanged', event => {
      win.__order.push(`menu:${String(event.visible)}`);
      win.__menuEvents.push({
        visible: event.visible, key: event.key, switchingTab: event.switchingTab,
      });
    });
    win.__api.addEventListener('columnVisible', event => {
      win.__order.push(`column:${String(event.visible)}`);
    });
    win.__api.setGridOption('columnDefs', options);
  }, defs);
  await page.waitForTimeout(150);
}

async function setDefs(page: Page, defs: Def[]): Promise<void> {
  await page.evaluate(options => {
    (window as unknown as GridWindow).__api.setGridOption('columnDefs', options);
  }, defs);
  await page.waitForTimeout(150);
}

async function openFullChooser(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as GridWindow).__api.showColumnChooser());
  await page.waitForTimeout(150);
}

async function rows(page: Page): Promise<RowState[]> {
  return page.evaluate(() => Array.from(
    document.querySelectorAll('[role="dialog"] [role="treeitem"]'),
  ).map(el => ({
    label: el.getAttribute('aria-label'),
    checked: el.getAttribute('aria-checked'),
    expanded: el.getAttribute('aria-expanded'),
  })));
}

async function clickRow(page: Page, index: number): Promise<void> {
  await page.locator('[role="dialog"] [role="treeitem"]').nth(index)
    .locator('input[type="checkbox"]').click({ force: true });
  await page.waitForTimeout(150);
}

async function activeLabel(page: Page): Promise<string | null> {
  return page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? null);
}

async function collapseFirstGroup(page: Page): Promise<void> {
  await page.locator('[role="dialog"] [role="treeitem"]').nth(0).focus();
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(150);
}

async function search(page: Page, value: string): Promise<void> {
  await page.locator('[role="dialog"] input[aria-label="Search columns"], '
    + '[role="dialog"] input[aria-label="Filter Columns Input"]').first().fill(value);
  await page.waitForTimeout(750);
}

async function hiddenOf(page: Page, id: string): Promise<boolean> {
  return page.evaluate(colId => (window as unknown as GridWindow).__api.getColumnState()
    .find(item => item.colId === colId)?.hide === true, id);
}

test('M7 round-44 full-tree group direction follows individual leaf toggles', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [{ groupId: 'g1', headerName: 'Metrics', children: [a, b] }]);
    await openFullChooser(page);

    await clickRow(page, 0);
    expect(await activeLabel(page)).toBe('Metrics Column Group');
    expect(await hiddenOf(page, 'a')).toBe(true);
    expect(await hiddenOf(page, 'b')).toBe(true);
    await clickRow(page, 1);
    expect(await activeLabel(page)).toBe('Alpha Column');
    await clickRow(page, 2);
    expect((await rows(page))[0]?.checked).toBe('true');

    await clickRow(page, 0);
    expect(await hiddenOf(page, 'a')).toBe(true);
    expect(await hiddenOf(page, 'b')).toBe(true);
  }
});

test('M7 round-44 full-tree search does not freeze subsequent live locks', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [{
      groupId: 'g1', headerName: 'Metrics', children: [
        { ...a, hide: true, lockVisible: true }, b,
      ],
    }]);
    await openFullChooser(page);
    await search(page, 'Alpha');
    await search(page, '');
    await setDefs(page, [{
      groupId: 'g1', headerName: 'Metrics', children: [{ ...a, hide: true }, b],
    }]);
    expect((await rows(page))[0]?.checked).toBe('mixed');

    await clickRow(page, 0);
    expect(await hiddenOf(page, 'a')).toBe(false);
    expect(await hiddenOf(page, 'b')).toBe(false);
  }
});

test('M7 round-44 group expansion follows identity across reorder', async ({ page }) => {
  for (const mode of ['groupId', 'leaves'] as const) {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      const first = {
        ...(mode === 'groupId' ? { groupId: 'g1' } : {}),
        headerName: mode === 'groupId' ? 'G1' : 'G', children: [a],
      };
      const second = {
        ...(mode === 'groupId' ? { groupId: 'g2' } : {}),
        headerName: mode === 'groupId' ? 'G2' : 'G', children: [b],
      };
      await load(page, side, [first, second]);
      await openFullChooser(page);
      await collapseFirstGroup(page);
      await setDefs(page, [second, first]);

      const current = await rows(page);
      if (mode === 'groupId') {
        expect(current.map(row => [row.label, row.expanded])).toEqual([
          ['G2 Column Group', 'true'], ['Beta Column', null], ['G1 Column Group', 'false'],
        ]);
      } else {
        expect(current.map(row => row.expanded)).toEqual(['true', null, 'false']);
      }
    }
  }
});

test('M7 round-44 postProcessPopup hide is ignored during the initial chooser mount', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [a, b]);
    await page.evaluate(() => {
      const win = window as unknown as GridWindow;
      win.__api.setGridOption('postProcessPopup', params => {
        if ((params as { type?: string }).type === 'columnChooser') {
          win.__api.hideColumnChooser();
        }
      });
      win.__menuEvents = [];
    });
    await openFullChooser(page);
    expect(await page.evaluate(() => document.querySelectorAll('[role="dialog"]').length)).toBe(1);
    expect(await page.evaluate(() => (window as unknown as GridWindow).__menuEvents))
      .toEqual([{ visible: true, key: 'columnChooser', switchingTab: false }]);

    await page.evaluate(() => (window as unknown as GridWindow).__api.hideColumnChooser());
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => document.querySelectorAll('[role="dialog"]').length)).toBe(0);
    expect(await page.evaluate(() => (window as unknown as GridWindow).__menuEvents))
      .toEqual([
        { visible: true, key: 'columnChooser', switchingTab: false },
        { visible: false, key: 'columnChooser', switchingTab: false },
      ]);
  }
});

test('M7 round-44 postProcessPopup store update keeps chooser visibility events', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [a, b]);
    await page.evaluate(() => {
      const win = window as unknown as GridWindow;
      let ran = false;
      win.__order = [];
      win.__api.setGridOption('postProcessPopup', params => {
        const input = params as { type?: string };
        if (input.type === 'columnChooser' && !ran) {
          ran = true;
          win.__api.setColumnsVisible(['a'], false);
        }
      });
      win.__menuEvents = [];
    });

    await openFullChooser(page);
    expect(await page.evaluate(() => (window as unknown as GridWindow).__order))
      .toEqual(['menu:true', 'column:false']);
    expect(await page.evaluate(() => (window as unknown as GridWindow).__menuEvents))
      .toEqual([{ visible: true, key: 'columnChooser', switchingTab: false }]);

    await page.evaluate(() => (window as unknown as GridWindow).__api.hideColumnChooser());
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => (window as unknown as GridWindow).__menuEvents))
      .toEqual([
        { visible: true, key: 'columnChooser', switchingTab: false },
        { visible: false, key: 'columnChooser', switchingTab: false },
      ]);
  }
});
