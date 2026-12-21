import { expect, test, type Page } from '@playwright/test';
import { chooserTreeTrace, gotoSide, type Side } from './column-menu-driver';

type Def = Record<string, unknown>;
interface GridWindow extends Window {
  __api: {
    setGridOption(key: string, value: unknown): void;
    showColumnChooser(params?: unknown): void;
  };
}

const a = { colId: 'a', headerName: 'Alpha' };
const b = { colId: 'b', headerName: 'Beta' };
const c = { colId: 'c', headerName: 'Gamma' };

async function load(page: Page, side: Side, defs: Def[]): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.waitForFunction(() => Boolean((window as unknown as GridWindow).__api));
  await page.evaluate(columns => {
    (window as unknown as GridWindow).__api.setGridOption('columnDefs', columns);
  }, defs);
  await page.waitForTimeout(150);
}

async function openChooser(page: Page, contract = false): Promise<void> {
  await page.evaluate(value => {
    (window as unknown as GridWindow).__api.showColumnChooser(
      value ? { contractColumnSelection: true } : undefined,
    );
  }, contract);
  await page.waitForTimeout(150);
}

async function setDefs(page: Page, defs: Def[]): Promise<void> {
  await page.evaluate(columns => {
    (window as unknown as GridWindow).__api.setGridOption('columnDefs', columns);
  }, defs);
  await page.waitForTimeout(150);
}

async function toggleRow(page: Page, index: number, key: 'ArrowLeft' | 'ArrowRight'): Promise<void> {
  await page.locator('[role="dialog"] [role="treeitem"]').nth(index).focus();
  await page.keyboard.press(key);
  await page.waitForTimeout(150);
}

async function groupState(page: Page): Promise<Array<[string, string | null]>> {
  const rows = await chooserTreeTrace(page);
  return rows.filter(row => row.expanded !== null).map(row => [row.label, row.expanded]);
}

test('M7 round-47 matched explicit ids do not pollute remaining unique labels', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [
      { groupId: 'id1', headerName: 'M', children: [a] },
      { headerName: 'M', children: [b, c] },
    ]);
    await openChooser(page);
    await toggleRow(page, 2, 'ArrowLeft');
    await setDefs(page, [
      { groupId: 'id1', headerName: 'M', children: [a] },
      { headerName: 'M', children: [b] },
      { headerName: 'X', children: [c] },
    ]);
    expect(await groupState(page)).toEqual([
      ['M Column Group', 'true'], ['M Column Group', 'false'], ['X Column Group', 'true'],
    ]);
  }
});

test('M7 round-47 same labels at different heights retain their own expansion state', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [
      { headerName: 'Same', children: [
        { headerName: 'Same', children: [a, b] }, c,
      ] },
    ]);
    await openChooser(page);
    await toggleRow(page, 1, 'ArrowLeft');
    await setDefs(page, [
      { headerName: 'Same', children: [
        { headerName: 'Same', children: [a] },
        { headerName: 'X', children: [b] },
      ] },
    ]);
    expect(await groupState(page)).toEqual([
      ['Same Column Group', 'true'],
      ['Same Column Group', 'false'],
      ['X Column Group', 'true'],
    ]);

    await load(page, side, [
      { headerName: 'Same', children: [{ headerName: 'Same', children: [a, b] }] },
    ]);
    await openChooser(page, true);
    await toggleRow(page, 0, 'ArrowRight');
    await toggleRow(page, 1, 'ArrowRight');
    await setDefs(page, [
      { headerName: 'Same', children: [
        { headerName: 'Same', children: [a] },
        { headerName: 'X', children: [b] },
      ] },
    ]);
    expect(await groupState(page)).toEqual([
      ['Same Column Group', 'true'],
      ['Same Column Group', 'true'],
      ['X Column Group', 'false'],
    ]);

    await load(page, side, [
      { headerName: 'Same', children: [{ headerName: 'Same', children: [a, b] }] },
    ]);
    await openChooser(page);
    await toggleRow(page, 1, 'ArrowLeft');
    await setDefs(page, [
      { headerName: 'Same', children: [
        { headerName: 'Same', children: [a] },
        { headerName: 'Same', children: [b] },
      ] },
    ]);
    expect(await groupState(page)).toEqual([
      ['Same Column Group', 'true'],
      ['Same Column Group', 'true'],
      ['Same Column Group', 'false'],
    ]);
  }
});
