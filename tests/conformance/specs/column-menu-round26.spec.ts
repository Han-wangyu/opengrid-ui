import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Api {
  getColumnState(): Array<{ colId: string }>;
  setGridOption(key: string, value: unknown): void;
  moveColumns(ids: string[], toIndex: number): void;
}
interface R26Window extends Window { __api: Api }

type Def = Record<string, unknown>;

async function load(page: Page, side: Side, source: Def, defaults?: Def): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.evaluate(({ def, defaultDefs }) => {
    const api = (window as unknown as R26Window).__api;
    if (defaultDefs) api.setGridOption('defaultColDef', defaultDefs);
    api.setGridOption('columnDefs', [
      def,
      { colId: 'b', headerName: 'B', width: 110 },
      { colId: 'c', headerName: 'C', width: 110, lockPosition: false },
    ]);
  }, { def: source, defaultDefs: defaults });
  await page.waitForTimeout(200);
}

async function order(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as R26Window).__api
    .getColumnState().map(column => column.colId));
}

async function dragToLast(page: Page, side: Side, source: string): Promise<void> {
  const header = (id: string) => side === 'opengrid'
    ? `[data-og-col-id="${id}"]`
    : `.ag-header-cell[col-id="${id}"]`;
  const grip = page.locator(`[data-og-move-column="${source}"]`).first();
  const handle = side === 'opengrid' && await grip.count()
    ? `[data-og-move-column="${source}"]`
    : header(source);
  const from = await page.locator(handle).first().boundingBox();
  const to = await page.locator(header('c')).first().boundingBox();
  if (!from || !to) throw new Error(`Missing header ${source} or c on ${side}`);
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2 + 4, { steps: 4 });
  await page.mouse.move(to.x + to.width * 0.75, to.y + to.height / 2 + 4, { steps: 16 });
  await page.waitForTimeout(150);
  await page.mouse.up();
  await page.waitForTimeout(350);
}

const cases: Array<{ name: string; source: Def; locked: boolean; defaults?: Def }> = [
  { name: 'normal', source: { colId: 'a', headerName: 'A' }, locked: false },
  { name: 'suppressMovable', source: { colId: 'a', headerName: 'A', suppressMovable: true }, locked: true },
  { name: 'lockPosition true', source: { colId: 'a', headerName: 'A', lockPosition: true }, locked: true },
  { name: 'lockPosition left', source: { colId: 'a', headerName: 'A', lockPosition: 'left' }, locked: true },
  { name: 'lockPosition right', source: { colId: 'a', headerName: 'A', lockPosition: 'right' }, locked: true },
  {
    name: 'false overrides default true',
    source: { colId: 'a', headerName: 'A', lockPosition: false },
    locked: false,
    defaults: { lockPosition: true },
  },
  {
    name: 'null overrides default true',
    source: { colId: 'a', headerName: 'A', lockPosition: null },
    locked: false,
    defaults: { lockPosition: true },
  },
];

test.describe('M7 round-26 header movability', () => {
  test('only active suppressMovable and lockPosition values block dragging', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      for (const item of cases) {
        await load(page, side, item.source, item.defaults);
        const before = await order(page);
        if (side === 'opengrid') {
          const grips = await page.locator(`[data-og-move-column="a"]`).count();
          expect(grips, `${side} ${item.name}`).toBe(item.locked ? 0 : 1);
        }
        await dragToLast(page, side, 'a');
        const after = await order(page);
        if (item.locked) {
          expect(after, `${side} ${item.name}`).toEqual(before);
        } else {
          expect(after, `${side} ${item.name}`).not.toEqual(before);
          expect(after.at(-1), `${side} ${item.name}`).toBe('a');
        }
      }
    }
  });

  test('suppressMovable still accepts programmatic column moves', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, { colId: 'a', headerName: 'A', suppressMovable: true });
      const before = await order(page);
      await page.evaluate(() => (window as unknown as R26Window).__api.moveColumns(['a'], 2));
      await page.waitForTimeout(250);
      const after = await order(page);
      expect(after, side).not.toEqual(before);
      expect(after.at(-1), side).toBe('a');
    }
  });

  test('group-label searches exclude locked leaves and all-locked groups are disabled', async ({ page }) => {
    const defs: Def[] = [{
      headerName: 'Group1',
      children: [
        { colId: 'a', headerName: 'LockedShown', lockVisible: true },
        { colId: 'b', headerName: 'NormalHidden', hide: true },
      ],
    }, {
      headerName: 'Group2',
      children: [
        { colId: 'c', headerName: 'LockedHidden', lockVisible: true, hide: true },
        { colId: 'd', headerName: 'NormalShown' },
      ],
    }, {
      headerName: 'AllLockedVis',
      children: [{ colId: 'e', headerName: 'OnlyLocked', lockVisible: true }],
    }];

    for (const side of ['reference', 'opengrid'] as Side[]) {
      await page.goto('about:blank');
      await gotoSide(page, side);
      await page.evaluate(columns => (window as unknown as R26Window).__api.setGridOption('columnDefs', columns), defs);
      await page.waitForTimeout(200);
      await page.evaluate(() => (window as unknown as R26Window).__api.showColumnChooser());
      await page.waitForTimeout(200);

      for (const [query, expected] of [
        ['Group1', { checked: false, indeterminate: false, disabled: false }],
        ['Group2', { checked: true, indeterminate: false, disabled: false }],
        ['AllLockedVis', { checked: false, indeterminate: false, disabled: true }],
      ] as const) {
        await page.locator('input[aria-label="Search columns"]').fill(query);
        await page.waitForTimeout(550);
        const rows = await page.evaluate(() => Array.from(document.querySelectorAll('[role="treeitem"]')).map(row => ({
          label: row.getAttribute('aria-label') ?? '',
          checked: row.querySelector('input[type="checkbox"]')?.checked,
          indeterminate: row.querySelector('input[type="checkbox"]')?.indeterminate,
          disabled: row.querySelector('input[type="checkbox"]')?.disabled,
        })));
        const group = rows.find(row => row.label.startsWith(query));
        expect(group, `${side} ${query}`).toMatchObject(expected);
      }

      const before = await page.evaluate(() => (window as unknown as R26Window).__api
        .getColumnState().map(column => [column.colId, column.hide === true]));
      await page.locator('[role="treeitem"][aria-label^="AllLockedVis"]').click();
      await page.waitForTimeout(150);
      const after = await page.evaluate(() => (window as unknown as R26Window).__api
        .getColumnState().map(column => [column.colId, column.hide === true]));
      expect(after, side).toEqual(before);
    }
  });
});
