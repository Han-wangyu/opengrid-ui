import { expect, test, type Page } from '@playwright/test';
import { setupRound105 } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

interface TestApi {
  updateGridOptions(options: Record<string, unknown>): void;
  showColumnChooser(options?: Record<string, unknown>): void;
  moveColumns(ids: string[], target: number): void;
  setColumnsVisible(ids: string[], visible: boolean): void;
  getColumnState(): Array<{ colId: string; hide?: boolean }>;
}
interface VisibilityEvent {
  visible?: boolean;
  source?: string;
  cols: string[];
}
interface TestWindow extends Window {
  __api: TestApi;
  __visEvents: VisibilityEvent[];
}

const rows = [{ id: 'r0', a: 'A', b: 'B', c: 'C', d: 'D', x: 'X', y: 'Y' }];
const leaf = (id: string, headerName = id.toUpperCase(), lockVisible = false) => ({
  colId: id, field: id, headerName, width: 160,
  ...(lockVisible ? { lockVisible: true } : {}),
});
const group = (headerName: string, ids: string[], groupId?: string, lockedFirst = false) => ({
  ...(groupId === undefined ? {} : { groupId }),
  headerName,
  children: ids.map((id, index) => leaf(
    id,
    id === 'a' ? 'AlphaLock' : id === 'c' ? 'AlphaFree' : id.toUpperCase(),
    lockedFirst && index === 0,
  )),
});

async function setup(page: Page, side: Side, defs: Record<string, unknown>[]) {
  await page.goto('about:blank');
  await page.setViewportSize({ width: 1400, height: 700 });
  await setupRound105(page, side, defs, rows);
  await page.evaluate(() => {
    const w = window as unknown as TestWindow;
    w.__visEvents = [];
    w.__api.updateGridOptions({
      onColumnVisible: (event: {
        visible?: boolean;
        source?: string;
        columns?: Array<{ getColId(): string }>;
        column?: { getColId(): string };
      }) => {
        w.__visEvents.push({
          visible: event.visible,
          source: event.source,
          cols: (event.columns ?? (event.column ? [event.column] : []))
            .map(column => column.getColId()),
        });
      },
    });
  });
}

async function showChooser(page: Page, layout = false) {
  await page.evaluate(useLayout => {
    (window as unknown as TestWindow).__api.showColumnChooser(useLayout ? {
      columnLayout: [{ headerName: 'LayGroup', children: [{ colId: 'a' }, { colId: 'b' }] }],
    } : undefined);
  }, layout);
  await page.waitForTimeout(180);
}

async function search(page: Page, text: string) {
  await page.locator('input[aria-label="Search columns"]').fill(text);
  await page.waitForTimeout(550);
}

function groupRow(page: Page, label: string, index = 0) {
  return page.locator(`[role="dialog"] [role="treeitem"][aria-label="${label} Column Group"]`).nth(index);
}

async function clickGroup(page: Page, label: string, index = 0) {
  await groupRow(page, label, index).locator('input[type="checkbox"]').click({ force: true });
  await page.waitForTimeout(180);
}

async function collapseGroup(page: Page, side: Side, label: string, index = 0) {
  const row = groupRow(page, label, index);
  const toggle = side === 'reference'
    ? row.locator('.ag-column-group-icons')
    : row.locator('span[aria-hidden="true"]').first();
  await toggle.click();
  await page.waitForTimeout(180);
}

async function expectChecked(page: Page, label: string, checked: boolean, index = 0) {
  await expect(groupRow(page, label, index)).toHaveAttribute('aria-checked', String(checked));
}

async function expectExpanded(page: Page, label: string, expanded: boolean) {
  await expect(groupRow(page, label)).toHaveAttribute('aria-expanded', String(expanded));
}

async function updateDefs(page: Page, defs: Record<string, unknown>[]) {
  await page.evaluate(columnDefs => {
    (window as unknown as TestWindow).__api.updateGridOptions({ columnDefs });
  }, defs);
  await page.waitForTimeout(250);
}

async function hiddenColumns(page: Page) {
  return page.evaluate(() => (window as unknown as TestWindow).__api.getColumnState()
    .filter(column => column.hide).map(column => column.colId));
}

async function clickSelectAll(page: Page, side: Side) {
  const selector = side === 'reference'
    ? '.ag-column-select-header input[type="checkbox"]'
    : '.og-chooser-header input[type="checkbox"]';
  await page.locator(selector).click({ force: true });
  await page.waitForTimeout(180);
}

const swapped = [
  group('G2', ['c', 'd'], 'dup'), group('G1', ['a', 'b'], 'dup'),
];
const prepended = [
  group('G0', ['c', 'd'], 'dup'), group('G1', ['a', 'b'], 'dup'),
];

test.describe('M7 round-170 chooser succession and override lifecycle', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const [name, next, first, second] of [
      ['swap', swapped, 'G2', 'G1'],
      ['prepend', prepended, 'G0', 'G1'],
    ] as const) {
      test(`keeps collapsed trailing-family position after ${name} (${side})`, async ({ page }) => {
        await setup(page, side, [
          group('G1', ['a', 'b'], 'dup'), group('Sep1', ['x']),
          ...(name === 'swap' ? [group('G2', ['c', 'd'], 'dup'), group('Sep2', ['y'])] : []),
        ]);
        await page.evaluate(useSwap => {
          const api = (window as unknown as TestWindow).__api;
          api.moveColumns(['x'], 1);
          if (useSwap) api.moveColumns(['y'], 4);
          api.showColumnChooser();
        }, name === 'swap');
        await page.waitForTimeout(200);
        await collapseGroup(page, side, 'G1', 1);
        await updateDefs(page, [...next]);
        await expectExpanded(page, first, false);
        await expectExpanded(page, second, true);
      });
    }

    test(`clears stale override after unlock/hide and reveals on next click (${side})`, async ({ page }) => {
      await setup(page, side, [group('MixGroup', ['a', 'b'], undefined, true)]);
      await showChooser(page);
      await search(page, 'AlphaLock');
      await clickGroup(page, 'MixGroup');
      await expectChecked(page, 'MixGroup', true);

      await page.evaluate(columnDefs => {
        const api = (window as unknown as TestWindow).__api;
        api.updateGridOptions({ columnDefs });
        api.setColumnsVisible(['a'], false);
      }, [group('MixGroup', ['a', 'b'])]);
      await page.waitForTimeout(250);
      await expectChecked(page, 'MixGroup', false);
      expect(await hiddenColumns(page)).toEqual(['a']);

      await page.evaluate(() => { (window as unknown as TestWindow).__visEvents = []; });
      await clickGroup(page, 'MixGroup');
      await expectChecked(page, 'MixGroup', true);
      expect(await hiddenColumns(page)).toEqual([]);
      expect(await page.evaluate(() => (window as unknown as TestWindow).__visEvents))
        .toEqual([{ visible: true, source: 'columnMenu', cols: ['a'] }]);
    });

    test(`resets override when a sibling visibility changes (${side})`, async ({ page }) => {
      await setup(page, side, [group('MixGroup', ['a', 'b'], undefined, true)]);
      await showChooser(page);
      await search(page, 'AlphaLock');
      await clickGroup(page, 'MixGroup');
      await page.evaluate(() => (window as unknown as TestWindow).__api.setColumnsVisible(['b'], false));
      await page.waitForTimeout(220);
      await expectChecked(page, 'MixGroup', false);
      expect(await hiddenColumns(page)).toEqual(['b']);
    });

    for (const [name, query, defs, expectedHidden] of [
      ['no-op Select All', 'AlphaLock', [
        group('MixGroup', ['a', 'b'], undefined, true), group('OtherGroup', ['c']),
      ], []],
      ['mixed-search Select All', 'Alpha', [
        group('MixGroup', ['a', 'b'], undefined, true), group('OtherGroup', ['c']),
      ], ['c']],
    ] as const) {
      test(`clears temporary checked state after ${name} (${side})`, async ({ page }) => {
        await setup(page, side, [...defs]);
        await showChooser(page);
        await search(page, query);
        await clickGroup(page, 'MixGroup');
        await expectChecked(page, 'MixGroup', true);
        await clickSelectAll(page, side);
        await expectChecked(page, 'MixGroup', false);
        expect(await hiddenColumns(page)).toEqual([...expectedHidden]);
      });
    }

    test(`uses rendered checked state after layout leaf becomes locked (${side})`, async ({ page }) => {
      await setup(page, side, [leaf('a', 'AlphaCol'), leaf('b', 'BetaCol')]);
      await showChooser(page, true);
      await search(page, 'AlphaCol');
      await updateDefs(page, [leaf('a', 'AlphaCol', true), leaf('b', 'BetaCol')]);
      await expectChecked(page, 'LayGroup', true);
      await clickGroup(page, 'LayGroup');
      await expectChecked(page, 'LayGroup', false);
      expect(await hiddenColumns(page)).toEqual([]);
      await clickGroup(page, 'LayGroup');
      await expectChecked(page, 'LayGroup', true);
      expect(await hiddenColumns(page)).toEqual([]);
    });
  }
});
