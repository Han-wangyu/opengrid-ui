import { expect, test, type Page } from '@playwright/test';
import { chooserTreeTrace, gotoSide, type Side } from './column-menu-driver';

type Def = Record<string, unknown>;
interface GridEvent {
  visible?: boolean;
  key?: string;
  pinned?: string | null;
  columns?: Array<{ getColId(): string }>;
  column?: { getColId(): string };
}
interface GridApi {
  setGridOption(key: string, value: unknown): void;
  addEventListener(type: string, listener: (event: GridEvent) => void): void;
  showColumnMenu(key: string): void;
  showColumnChooser(): void;
  hideColumnChooser(): void;
  setColumnsVisible(keys: string[], visible: boolean): void;
  setColumnsPinned(keys: string[], pinned: string): void;
  applyColumnState(params: { state: Array<Record<string, unknown>> }): void;
}
interface GridWindow extends Window {
  __api: GridApi;
  __log: string[];
}

const a = { colId: 'a', headerName: 'Alpha' };
const b = { colId: 'b', headerName: 'Beta' };
const c = { colId: 'c', headerName: 'Gamma' };

async function load(page: Page, side: Side, defs: Def[]): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.waitForFunction(() => Boolean((window as unknown as GridWindow).__api));
  await page.evaluate(columns => {
    const win = window as unknown as GridWindow;
    win.__log = [];
    const ids = (event: GridEvent): string => {
      const columns = event.columns ?? (event.column ? [event.column] : []);
      return columns.map(column => column.getColId()).join(',');
    };
    win.__api.addEventListener('columnMenuVisibleChanged', event => {
      win.__log.push(`menu:${String(event.visible)}:${String(event.key)}`);
    });
    win.__api.addEventListener('columnVisible', event => {
      win.__log.push(`vis:${String(event.visible)}:${ids(event)}`);
    });
    win.__api.addEventListener('columnPinned', event => {
      win.__log.push(`pin:${String(event.pinned)}:${ids(event)}`);
    });
    win.__api.addEventListener('sortChanged', event => {
      win.__log.push(`sort:${ids(event)}`);
    });
    win.__api.setGridOption('columnDefs', columns);
  }, defs);
  await page.waitForTimeout(150);
  await page.evaluate(() => { (window as unknown as GridWindow).__log = []; });
}

async function openChooser(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as GridWindow).__api.showColumnChooser());
  await page.waitForTimeout(150);
}

async function setDefs(page: Page, defs: Def[]): Promise<void> {
  await page.evaluate(columns => {
    (window as unknown as GridWindow).__api.setGridOption('columnDefs', columns);
  }, defs);
  await page.waitForTimeout(150);
}

async function collapseFirstRow(page: Page, index = 0): Promise<void> {
  await page.locator('[role="dialog"] [role="treeitem"]').nth(index).focus();
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(150);
}

async function groupState(page: Page): Promise<Array<[string, string | null]>> {
  const rows = await chooserTreeTrace(page);
  return rows.filter(row => row.expanded !== null).map(row => [row.label, row.expanded]);
}

test('M7 round-45 popup post-processing preserves cross-channel event order', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [a, b]);
    await page.evaluate(() => {
      const win = window as unknown as GridWindow;
      let ran = false;
      win.__api.setGridOption('postProcessPopup', params => {
        if ((params as { type?: string }).type !== 'columnMenu' || ran) return;
        ran = true;
        win.__api.setColumnsVisible(['b'], false);
      });
      win.__api.showColumnMenu('a');
    });
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => (window as unknown as GridWindow).__log)).toEqual([
      'vis:false:b', 'menu:true:columnMenu',
    ]);

    await load(page, side, [a, b, c]);
    await page.evaluate(() => {
      const win = window as unknown as GridWindow;
      let ran = false;
      win.__api.setGridOption('postProcessPopup', params => {
        if ((params as { type?: string }).type !== 'columnChooser' || ran) return;
        ran = true;
        win.__api.setColumnsPinned(['a'], 'left');
        win.__api.applyColumnState({ state: [{ colId: 'b', sort: 'asc', hide: true }] });
      });
    });
    await openChooser(page);
    expect(await page.evaluate(() => (window as unknown as GridWindow).__log)).toEqual([
      'menu:true:columnChooser', 'pin:left:a', 'vis:false:b', 'sort:b',
    ]);
  }
});

test('M7 round-45 synchronous chooser close keeps a clean close/reopen lifecycle', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [a, b]);
    await page.evaluate(() => {
      const win = window as unknown as GridWindow;
      let ran = false;
      win.__api.setGridOption('postProcessPopup', params => {
        if ((params as { type?: string }).type === 'columnChooser' && !ran) {
          ran = true;
          win.__api.setColumnsVisible(['a'], false);
        }
      });
      win.__api.showColumnChooser();
      win.__api.hideColumnChooser();
    });
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => (window as unknown as GridWindow).__log)).toEqual([
      'menu:true:columnChooser', 'vis:false:a', 'menu:false:columnChooser',
    ]);

    await openChooser(page);
    await page.evaluate(() => (window as unknown as GridWindow).__api.hideColumnChooser());
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => (window as unknown as GridWindow).__log.slice(-2))).toEqual([
      'menu:true:columnChooser', 'menu:false:columnChooser',
    ]);
  }
});

test('M7 round-45 nested, replaced and split groups retain the reference expansion state', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [
      { headerName: 'Outer', children: [{ headerName: 'Inner', children: [a] }] },
      { headerName: 'Other', children: [b] },
    ]);
    await openChooser(page);
    await collapseFirstRow(page, 1);
    await setDefs(page, [
      { headerName: 'Other', children: [b] },
      { headerName: 'Outer2', children: [{ headerName: 'Inner2', children: [a] }] },
    ]);
    expect(await groupState(page)).toEqual([
      ['Other Column Group', 'true'],
      ['Outer2 Column Group', 'true'],
      ['Inner2 Column Group', 'false'],
    ]);

    await load(page, side, [
      { groupId: 'g1', headerName: 'G1', children: [a] },
      { groupId: 'g2', headerName: 'G2', children: [b] },
    ]);
    await openChooser(page);
    await collapseFirstRow(page);
    await setDefs(page, [
      { groupId: 'g3', headerName: 'G3', children: [c] },
      { groupId: 'g2', headerName: 'G2', children: [b] },
    ]);
    expect(await groupState(page)).toEqual([
      ['G3 Column Group', 'true'], ['G2 Column Group', 'true'],
    ]);

    await load(page, side, [
      { headerName: 'M', children: [a, b] },
      { headerName: 'N', children: [c] },
    ]);
    await openChooser(page);
    await collapseFirstRow(page);
    await setDefs(page, [
      { headerName: 'M', children: [a] },
      { headerName: 'M', children: [b] },
      { headerName: 'N', children: [c] },
    ]);
    expect(await groupState(page)).toEqual([
      ['M Column Group', 'true'],
      ['M Column Group', 'false'],
      ['N Column Group', 'true'],
    ]);
  }
});
