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

test('M7 round-46 unique labels and leaf-parent height survive splits, swaps and wrapping', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [
      { headerName: 'M', children: [a, b] },
      { headerName: 'N', children: [c] },
    ]);
    await openChooser(page);
    await toggleRow(page, 0, 'ArrowLeft');
    await setDefs(page, [
      { headerName: 'M', children: [a] },
      { headerName: 'X', children: [b] },
      { headerName: 'N', children: [c] },
    ]);
    expect(await groupState(page)).toEqual([
      ['M Column Group', 'false'], ['X Column Group', 'true'], ['N Column Group', 'true'],
    ]);

    await load(page, side, [
      { headerName: 'G1', children: [a] },
      { headerName: 'G2', children: [b] },
    ]);
    await openChooser(page);
    await toggleRow(page, 0, 'ArrowLeft');
    await setDefs(page, [
      { headerName: 'G2', children: [a] },
      { headerName: 'G1', children: [b] },
    ]);
    expect(await groupState(page)).toEqual([
      ['G2 Column Group', 'true'], ['G1 Column Group', 'false'],
    ]);

    await load(page, side, [
      { headerName: 'G1', children: [a, b] },
      { headerName: 'G2', children: [c] },
    ]);
    await openChooser(page);
    await toggleRow(page, 0, 'ArrowLeft');
    await setDefs(page, [
      { headerName: 'Outer', children: [{ headerName: 'G1', children: [a, b] }] },
      { headerName: 'G2', children: [c] },
    ]);
    expect(await groupState(page)).toEqual([
      ['Outer Column Group', 'true'], ['G1 Column Group', 'false'], ['G2 Column Group', 'true'],
    ]);

    await load(page, side, [
      { headerName: 'Outer', children: [{ headerName: 'Inner', children: [a, b] }] },
      { headerName: 'G2', children: [c] },
    ]);
    await openChooser(page);
    await toggleRow(page, 1, 'ArrowLeft');
    await setDefs(page, [
      { headerName: 'Inner', children: [a, b] },
      { headerName: 'G2', children: [c] },
    ]);
    expect(await groupState(page)).toEqual([
      ['Inner Column Group', 'false'], ['G2 Column Group', 'true'],
    ]);

    await load(page, side, [
      { headerName: 'M', children: [a, b] },
      { headerName: 'N', children: [c] },
    ]);
    await openChooser(page, true);
    await toggleRow(page, 0, 'ArrowRight');
    await setDefs(page, [
      { headerName: 'M', children: [a] },
      { headerName: 'X', children: [b] },
      { headerName: 'N', children: [c] },
    ]);
    expect(await groupState(page)).toEqual([
      ['M Column Group', 'true'], ['X Column Group', 'false'], ['N Column Group', 'false'],
    ]);
  }
});

test('M7 round-46 occurrence fallback tracks duplicate ids and unkeyed group positions', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [
      { groupId: 'dup', headerName: 'Outer', children: [
        { groupId: 'dup', headerName: 'Inner', children: [a] },
      ] },
      { groupId: 'g2', headerName: 'G2', children: [b] },
    ]);
    await openChooser(page);
    await toggleRow(page, 1, 'ArrowLeft');
    await setDefs(page, [
      { groupId: 'g2', headerName: 'G2', children: [b] },
      { groupId: 'dup', headerName: 'Outer', children: [
        { groupId: 'dup', headerName: 'Inner', children: [a] },
      ] },
    ]);
    expect(await groupState(page)).toEqual([
      ['G2 Column Group', 'true'], ['Outer Column Group', 'true'], ['Inner Column Group', 'false'],
    ]);

    await load(page, side, [
      { groupId: '', headerName: 'G1', children: [a] },
      { headerName: 'G2', children: [b] },
    ]);
    await openChooser(page);
    await toggleRow(page, 0, 'ArrowLeft');
    await setDefs(page, [
      { headerName: 'G3', children: [c] },
      { headerName: 'G2', children: [b] },
    ]);
    expect(await groupState(page)).toEqual([
      ['G3 Column Group', 'true'], ['G2 Column Group', 'true'],
    ]);

    await load(page, side, [
      { headerName: 'G1', children: [a, b] }, c,
    ]);
    await openChooser(page);
    await toggleRow(page, 0, 'ArrowLeft');
    await setDefs(page, [
      a, { headerName: 'G2', children: [b, c] },
    ]);
    expect(await groupState(page)).toEqual([['G2 Column Group', 'false']]);
  }
});
