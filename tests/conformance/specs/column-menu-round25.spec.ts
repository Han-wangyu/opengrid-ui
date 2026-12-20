import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Api {
  showColumnMenu(id: string): void;
  hidePopupMenu(): void;
  showColumnChooser(): void;
  hideColumnChooser(): void;
  getColumnState(): Array<{ colId: string; hide?: boolean }>;
  setGridOption(key: string, value: unknown): void;
}
interface R25Window extends Window { __api: Api }

type Def = Record<string, unknown>;
const sides: Side[] = ['reference', 'opengrid'];

async function load(page: Page, side: Side, defs: Def[], defaults?: Def): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.evaluate(({ columns, defaultDefs }) => {
    const api = (window as unknown as R25Window).__api;
    if (defaultDefs) api.setGridOption('defaultColDef', defaultDefs);
    api.setGridOption('columnDefs', columns);
  }, { columns: defs, defaultDefs: defaults });
  await page.waitForTimeout(200);
}

async function menuLabels(page: Page, id: string): Promise<string[]> {
  await page.evaluate(colId => (window as unknown as R25Window).__api.showColumnMenu(colId), id);
  await page.waitForTimeout(180);
  const labels = await page.evaluate(() => Array.from(document.querySelectorAll(
    '[role="menuitem"], [role="menuitemradio"]',
  )).map(el => el.textContent?.trim().replace(/▶$/, '') ?? ''));
  await page.evaluate(() => (window as unknown as R25Window).__api.hidePopupMenu());
  await page.waitForTimeout(120);
  return labels;
}

async function hiddenState(page: Page): Promise<Array<[string, boolean]>> {
  return page.evaluate(() => (window as unknown as R25Window).__api
    .getColumnState().map(column => [column.colId, column.hide === true]));
}

async function chooserSnapshot(page: Page) {
  return page.evaluate(() => {
    const read = (input: HTMLInputElement | null) => input ? {
      checked: input.checked,
      indeterminate: input.indeterminate,
      disabled: input.disabled,
    } : null;
    const rows = Array.from(document.querySelectorAll('[role="treeitem"]')).map(row => ({
      id: row.getAttribute('aria-label') ?? '',
      ariaChecked: row.getAttribute('aria-checked'),
      ...read(row.querySelector('input[type="checkbox"]')),
    }));
    return {
      rows,
      all: read(document.querySelector('input[aria-label="Toggle All Columns Visibility"]')),
    };
  });
}

function row(snapshot: Awaited<ReturnType<typeof chooserSnapshot>>, label: string) {
  const found = snapshot.rows.find(item => item.id.startsWith(label));
  if (!found) throw new Error(`Missing chooser row ${label}`);
  return found;
}

async function toggleGroup(page: Page): Promise<void> {
  await page.locator('[role="treeitem"]', { hasText: 'Group1' }).first()
    .locator('input[type="checkbox"]').click();
  await page.waitForTimeout(180);
}

async function toggleAll(page: Page): Promise<void> {
  await page.locator('input[aria-label="Toggle All Columns Visibility"]').click();
  await page.waitForTimeout(180);
}

const lockDefs: Def[] = [
  { colId: 'a', width: 120 },
  { colId: 'b', width: 120, lockPosition: false, lockPinned: false },
  { colId: 'c', width: 120, lockPosition: null },
  { colId: 'd', width: 120, lockPosition: 'left' },
  { colId: 'e', width: 120, lockPosition: 'right' },
];

test.describe('M7 round-25 lock capabilities', () => {
  test('lockPosition nullish overrides and lockPinned remove only their menu groups', async ({ page }) => {
    for (const side of sides) {
      await load(page, side, lockDefs, { lockPosition: true, lockPinned: true });
      const move: Record<string, boolean> = {};
      const pin: Record<string, boolean> = {};
      for (const id of ['a', 'b', 'c', 'd', 'e']) {
        const labels = await menuLabels(page, id);
        move[id] = labels.includes('Move Left') || labels.includes('Move Right');
        pin[id] = labels.includes('Pin Column');
      }
      expect(move, side).toEqual({ a: false, b: true, c: true, d: false, e: false });
      expect(pin, side).toEqual({ a: false, b: true, c: false, d: false, e: false });
    }
  });

  test('lockVisible disables leaves and is excluded from group and select-all actions', async ({ page }) => {
    const defs: Def[] = [{
      headerName: 'Group1',
      children: [
        { colId: 'a', headerName: 'LockedVis', width: 120, lockVisible: true },
        { colId: 'b', headerName: 'NormalVis', width: 120 },
      ],
    }, { colId: 'c', headerName: 'Other', width: 120 }];

    for (const side of sides) {
      await load(page, side, defs);
      await page.evaluate(() => (window as unknown as R25Window).__api.showColumnChooser());
      await page.waitForTimeout(200);
      const initial = await chooserSnapshot(page);
      expect(row(initial, 'LockedVis')).toMatchObject({ disabled: true, checked: true, ariaChecked: 'true' });
      expect(row(initial, 'NormalVis')).toMatchObject({ disabled: false, checked: true });
      expect(row(initial, 'Group1')).toMatchObject({ checked: true, indeterminate: false, ariaChecked: 'true' });
      expect(initial.all).toMatchObject({ checked: true, indeterminate: false });

      await page.locator('[role="treeitem"]', { hasText: 'LockedVis' }).first()
        .getByText('LockedVis', { exact: true }).click();
      await page.waitForTimeout(150);
      expect(await hiddenState(page), side).toEqual([['a', false], ['b', false], ['c', false]]);

      await toggleGroup(page);
      expect(await hiddenState(page), side).toEqual([['a', false], ['b', true], ['c', false]]);
      let snapshot = await chooserSnapshot(page);
      expect(row(snapshot, 'Group1')).toMatchObject({ checked: false, indeterminate: false, ariaChecked: 'false' });
      expect(snapshot.all).toMatchObject({ checked: false, indeterminate: true });

      await toggleGroup(page);
      await toggleAll(page);
      expect(await hiddenState(page), side).toEqual([['a', false], ['b', true], ['c', true]]);
      snapshot = await chooserSnapshot(page);
      expect(snapshot.all).toMatchObject({ checked: false, indeterminate: false });

      await toggleAll(page);
      expect(await hiddenState(page), side).toEqual([['a', false], ['b', false], ['c', false]]);
      await page.evaluate(() => (window as unknown as R25Window).__api.hideColumnChooser());
      await page.waitForTimeout(120);

      await load(page, side, defs.map((def, index) => index === 0 ? {
        ...def,
        children: [
          { colId: 'a', headerName: 'LockedVis', lockVisible: true, hide: true },
          { colId: 'b', headerName: 'NormalVis' },
        ],
      } : def));
      await page.evaluate(() => (window as unknown as R25Window).__api.showColumnChooser());
      await page.waitForTimeout(200);
      const hiddenLocked = await chooserSnapshot(page);
      expect(row(hiddenLocked, 'LockedVis')).toMatchObject({ disabled: true, checked: false, ariaChecked: 'false' });
      expect(row(hiddenLocked, 'Group1')).toMatchObject({ checked: true, indeterminate: false, ariaChecked: 'true' });
      expect(hiddenLocked.all).toMatchObject({ checked: true, indeterminate: false });
      await toggleGroup(page);
      expect(await hiddenState(page), side).toEqual([['a', true], ['b', true], ['c', false]]);
      await page.evaluate(() => (window as unknown as R25Window).__api.hideColumnChooser());
      await page.waitForTimeout(120);

      await load(page, side, [
        { colId: 'a', headerName: 'A' },
        { colId: 'b', headerName: 'B', lockVisible: false },
        { colId: 'c', headerName: 'C', lockVisible: null },
      ], { lockVisible: true });
      await page.evaluate(() => (window as unknown as R25Window).__api.showColumnChooser());
      await page.waitForTimeout(200);
      const overrides = await chooserSnapshot(page);
      expect(row(overrides, 'A').disabled).toBe(true);
      expect(row(overrides, 'B').disabled).toBe(false);
      expect(row(overrides, 'C').disabled).toBe(false);
      await page.evaluate(() => (window as unknown as R25Window).__api.hideColumnChooser());
      await page.waitForTimeout(120);
    }
  });
});
