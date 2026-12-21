import { expect, test, type Page } from '@playwright/test';
import { chooserTreeTrace, gotoSide, type Side } from './column-menu-driver';

type Def = Record<string, unknown>;
interface GridEvent {
  type: string;
  source?: string;
}
interface GridApi {
  setGridOption(key: string, value: unknown): void;
  addEventListener(type: string, listener: (event: GridEvent) => void): void;
  showColumnChooser(): void;
  setColumnsVisible(keys: string[], visible: boolean): void;
  setColumnWidths(entries: Array<{ key: string; newWidth: number }>): void;
  setColumnsPinned(keys: string[], pinned: string | null): void;
  moveColumns(keys: string[], toIndex: number): void;
  applyColumnState(params: { state: Array<Record<string, unknown>>; applyOrder?: boolean }): void;
  resetColumnState(): void;
}
interface GridWindow extends Window {
  __api: GridApi;
  __eventLog: string[];
  __optionLog: string[];
}

const a = { colId: 'a', headerName: 'Alpha' };
const b = { colId: 'b', headerName: 'Beta' };
const c = { colId: 'c', headerName: 'Gamma' };
const d = { colId: 'd', headerName: 'Delta' };

async function load(page: Page, side: Side, defs: Def[]): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.waitForFunction(() => Boolean((window as unknown as GridWindow).__api));
  await page.evaluate(columns => {
    (window as unknown as GridWindow).__api.setGridOption('columnDefs', columns);
  }, defs);
  await page.waitForTimeout(150);
}

async function setDefs(page: Page, defs: Def[]): Promise<void> {
  await page.evaluate(columns => {
    (window as unknown as GridWindow).__api.setGridOption('columnDefs', columns);
  }, defs);
  await page.waitForTimeout(150);
}

async function collapseRow(page: Page, index: number): Promise<void> {
  await page.locator('[role="dialog"] [role="treeitem"]').nth(index).focus();
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(120);
}

async function groupState(page: Page): Promise<Array<[string, string | null]>> {
  const rows = await chooserTreeTrace(page);
  return rows.filter(row => row.expanded !== null).map(row => [row.label, row.expanded]);
}

test('M7 round-48 exact peers leave the surviving same-label group collapsed', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [
      { headerName: 'M', children: [a, b] },
      { headerName: 'M', children: [c] },
    ]);
    await page.evaluate(() => (window as unknown as GridWindow).__api.showColumnChooser());
    await page.waitForTimeout(150);
    await collapseRow(page, 0);
    await setDefs(page, [
      { headerName: 'M', children: [a] },
      { headerName: 'X', children: [b] },
      { headerName: 'M', children: [c] },
    ]);
    expect(await groupState(page), side).toEqual([
      ['M Column Group', 'false'], ['X Column Group', 'true'], ['M Column Group', 'true'],
    ]);
  }
});

test('M7 round-48 remaining unkeyed groups preserve collapsed queue order', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [
      { headerName: 'X', children: [a, b] },
      { headerName: 'Y', children: [c, d] },
    ]);
    await page.evaluate(() => (window as unknown as GridWindow).__api.showColumnChooser());
    await page.waitForTimeout(150);
    await collapseRow(page, 0);
    await setDefs(page, [
      { headerName: 'Y', children: [a, b] },
      { headerName: 'Z', children: [c, d] },
    ]);
    expect(await groupState(page), side).toEqual([
      ['Y Column Group', 'true'], ['Z Column Group', 'false'],
    ]);
  }
});

test('M7 round-48 everything events follow definition visibility apply and reset batches', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [a, b]);
    const result = await page.evaluate(async () => {
      const win = window as unknown as GridWindow;
      const api = win.__api;
      win.__eventLog = [];
      win.__optionLog = [];
      const types = [
        'columnEverythingChanged', 'columnVisible', 'columnPinned', 'columnMoved',
        'columnResized', 'sortChanged', 'columnsReset',
      ];
      for (const type of types) {
        api.addEventListener(type, event => {
          win.__eventLog.push(`${event.type}:${event.source}`);
        });
      }
      const flush = async () => {
        await new Promise(resolve => setTimeout(resolve, 60));
        const events = [...win.__eventLog];
        win.__eventLog = [];
        return events;
      };
      const out: Record<string, string[]> = {};

      api.resetColumnState();
      out.cleanReset = await flush();

      api.setColumnsVisible(['a'], false);
      out.hidden = await flush();
      api.resetColumnState();
      out.dirtyReset = await flush();

      api.setColumnsVisible(['a'], false);
      await flush();
      api.setGridOption('onColumnEverythingChanged', event => {
        win.__optionLog.push(`${event.type}:${event.source}`);
      });
      api.applyColumnState({ state: [] });
      out.emptyApply = await flush();
      out.option = [...win.__optionLog];
      win.__optionLog = [];

      api.applyColumnState({
        state: [
          { colId: 'b', width: 140, pinned: 'left', sort: 'asc' },
          { colId: 'a', hide: false },
        ],
        applyOrder: true,
      });
      out.mixedApply = await flush();

      api.setColumnWidths([{ key: 'b', newWidth: 140 }]);
      api.setColumnsPinned(['b'], 'left');
      api.moveColumns(['b'], 0);
      out.noop = await flush();

      api.setGridOption('columnDefs', [
        { colId: 'a', headerName: 'Alpha' },
        { colId: 'b', headerName: 'Beta' },
      ]);
      out.defs = await flush();
      api.setGridOption('defaultColDef', {});
      out.defaultDefs = await flush();
      return out;
    });

    expect(result.cleanReset, side).toEqual([
      'columnEverythingChanged:api', 'columnsReset:api',
    ]);
    expect(result.hidden, side).toEqual([
      'columnVisible:api', 'columnEverythingChanged:api',
    ]);
    expect(result.dirtyReset, side).toEqual([
      'columnVisible:api', 'columnEverythingChanged:api', 'columnsReset:api',
    ]);
    expect(result.emptyApply, side).toEqual(['columnEverythingChanged:api']);
    expect(result.option, side).toEqual(['columnEverythingChanged:api']);
    expect(result.mixedApply, side).toEqual([
      'columnResized:api', 'columnPinned:api', 'columnVisible:api',
      'columnMoved:api', 'sortChanged:api', 'columnEverythingChanged:api',
    ]);
    expect(result.noop, side).not.toContain('columnEverythingChanged:api');
    for (const key of ['defs', 'defaultDefs'] as const) {
      expect(result[key].filter(type => type === 'columnEverythingChanged:api'), side).toHaveLength(1);
      expect(result[key].at(-1), side).toBe('columnEverythingChanged:api');
    }
  }
});

test('M7 round-48 chooser visibility emits everything with columnMenu source', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [a, b]);
    await page.evaluate(() => {
      const win = window as unknown as GridWindow;
      win.__eventLog = [];
      win.__api.addEventListener('columnVisible', event => {
        win.__eventLog.push(`${event.type}:${event.source}`);
      });
      win.__api.addEventListener('columnEverythingChanged', event => {
        win.__eventLog.push(`${event.type}:${event.source}`);
      });
      win.__api.showColumnChooser();
    });
    await page.waitForTimeout(150);
    await page.locator('[role="dialog"] [role="treeitem"]').nth(0).focus();
    await page.keyboard.press(' ');
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => (window as unknown as GridWindow).__eventLog), side).toEqual([
      'columnVisible:columnMenu', 'columnEverythingChanged:columnMenu',
    ]);
  }
});
