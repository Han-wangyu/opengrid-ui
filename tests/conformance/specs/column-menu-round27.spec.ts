import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface ColumnState { colId: string; hide?: boolean; pinned?: string | null }
interface MovedEvent {
  source?: string;
  finished?: boolean;
  toIndex?: number;
  column?: { getColId(): string } | null;
  columns?: Array<{ getColId(): string }> | null;
}
interface FinalMove {
  source: string | null;
  finished: boolean | null;
  toIndex: number | null;
  column: string | null;
  columns: string[];
}
interface Api {
  getColumnState(): ColumnState[];
  setGridOption(key: string, value: unknown): void;
  setColumnsPinned(ids: string[], pin: null): void;
  setColumnsVisible(ids: string[], visible: boolean): void;
  showColumnChooser(options?: Record<string, boolean>): void; hideColumnChooser(): void;
  addEventListener(type: string, listener: (event: MovedEvent) => void): void;
}
interface R27Window extends Window { __api: Api; __moves: FinalMove[] }

type Def = Record<string, unknown>;

async function load(page: Page, side: Side, defs: Def[]): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.evaluate(columns => {
    const target = window as unknown as R27Window;
    target.__moves = [];
    target.__api.addEventListener('columnMoved', event => {
      if (event.finished !== true) return;
      target.__moves.push({
        source: event.source ?? null,
        finished: event.finished ?? null,
        toIndex: event.toIndex ?? null,
        column: event.column?.getColId() ?? null,
        columns: event.columns?.map(column => column.getColId()) ?? [],
      });
    });
    target.__api.setGridOption('columnDefs', columns);
  }, defs);
  await page.waitForTimeout(200);
}

async function state(page: Page): Promise<ColumnState[]> {
  return page.evaluate(() => (window as unknown as R27Window).__api.getColumnState());
}

async function order(page: Page): Promise<string[]> {
  return (await state(page)).map(column => column.colId);
}

function header(side: Side, id: string): string {
  return side === 'opengrid'
    ? `[data-og-col-id="${id}"][role="columnheader"]`
    : `.ag-header-cell[col-id="${id}"]`;
}

async function handle(page: Page, side: Side, id: string): Promise<string> {
  const grip = `[data-og-move-column="${id}"]`;
  return side === 'opengrid' && await page.locator(grip).count() ? grip : header(side, id);
}

async function drag(
  page: Page, from: string, to: string, ratio = 0.75,
  inspect?: () => Promise<string | null>,
): Promise<string | null> {
  const source = await page.locator(from).first().boundingBox();
  const target = await page.locator(to).first().boundingBox();
  if (!source || !target) throw new Error(`Missing drag boxes: ${from} -> ${to}`);
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(source.x + source.width / 2 + 12, source.y + source.height / 2 + 2, { steps: 4 });
  await page.mouse.move(target.x + target.width * ratio, target.y + target.height / 2 + 2, { steps: 16 });
  await page.waitForTimeout(120);
  const during = inspect ? await inspect() : null;
  await page.mouse.up();
  await page.waitForTimeout(300);
  return during;
}

async function visualHeaderOrder(page: Page, side: Side): Promise<string[]> {
  return page.evaluate(current => {
    const selector = current === 'opengrid'
      ? '[data-og-col-id][role="columnheader"]:not([aria-colspan])'
      : '.ag-header-cell[col-id]';
    return Array.from(document.querySelectorAll<HTMLElement>(selector))
      .map(cell => ({ id: cell.getAttribute(current === 'opengrid' ? 'data-og-col-id' : 'col-id') ?? '',
        x: cell.getBoundingClientRect().x }))
      .sort((a, b) => a.x - b.x)
      .map(cell => cell.id);
  }, side);
}

test.describe('M7 round-27 column order parity', () => {
  test('clears stale definition pins before a cross-lane drag', async ({ page }) => {
    const defs = [
      { colId: 'a', headerName: 'A', width: 120, pinned: 'left' },
      { colId: 'b', headerName: 'B', width: 120 },
      { colId: 'c', headerName: 'C', width: 120, pinned: 'right' },
    ];
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, defs);
      await page.evaluate(() => (window as unknown as R27Window).__api.setColumnsPinned(['a', 'c'], null));
      await page.waitForTimeout(200);
      if (side === 'opengrid') {
        for (const id of ['a', 'c']) {
          expect(await page.locator(header(side, id)).getAttribute('data-og-pinned')).toBeNull();
        }
      }
      await drag(page, await handle(page, side, 'b'), header(side, 'a'), 0.2);
      expect(await order(page), side).toEqual(['b', 'a', 'c']);
      await expect.poll(() => visualHeaderOrder(page, side), { message: side, timeout: 3000 })
        .toEqual(['b', 'a', 'c']);
    }
  });

  test('propagates descendant move locks through nested groups', async ({ page }) => {
    const normal = [
      { headerName: 'G1', children: [{ colId: 'a' }, { colId: 'b' }] },
      { headerName: 'G2', children: [{ colId: 'c' }, { colId: 'd' }] },
    ];
    const nested = [
      {
        headerName: 'G1',
        children: [
          { headerName: 'Inner', children: [{ colId: 'a', suppressMovable: true }] },
          { colId: 'b' },
        ],
      },
      { headerName: 'G2', children: [{ colId: 'c' }] },
    ];
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, normal);
      const g1 = side === 'opengrid'
        ? '.og-header-row:first-child [role="columnheader"]:has-text("G1")'
        : '.ag-header-group-cell:has-text("G1")';
      const g2 = side === 'opengrid'
        ? '.og-header-row:first-child [role="columnheader"]:has-text("G2")'
        : '.ag-header-group-cell:has-text("G2")';
      const normalGrip = `${g1} .og-column-grip`;
      const from = side === 'opengrid' && await page.locator(normalGrip).count() ? normalGrip : g1;
      await drag(page, from, g2);
      expect(await order(page), `${side} normal`).toEqual(['c', 'd', 'a', 'b']);

      await load(page, side, nested);
      if (side === 'opengrid') expect(await page.locator(normalGrip).count(), 'nested grip').toBe(0);
      await drag(page, g1, g2);
      expect(await order(page), `${side} nested`).toEqual(['a', 'b', 'c']);

      const hiddenLocked = [
        {
          headerName: 'G1',
          children: [
            { colId: 'h', hide: true, suppressMovable: true },
            { colId: 'a' },
          ],
        },
        { headerName: 'G2', children: [{ colId: 'b' }, { colId: 'c' }] },
      ];
      await load(page, side, hiddenLocked);
      if (side === 'opengrid') expect(await page.locator(normalGrip).count(), 'hidden locked grip').toBe(0);
      await drag(page, g1, g2);
      expect(await order(page), `${side} hidden locked`).toEqual(['h', 'a', 'b', 'c']);
      expect(await page.evaluate(() => (window as unknown as R27Window).__moves), `${side} locked moves`).toEqual([]);

      await load(page, side, hiddenLocked.map(group => ({
        ...group,
        children: group.children.map(column => ({ ...column, suppressMovable: false })),
      })));
      await drag(page, from, g2);
      expect(await order(page), `${side} hidden group leaf`).toEqual(['b', 'c', 'h', 'a']);
      expect(await page.evaluate(() => (window as unknown as R27Window).__moves), `${side} group move`)
        .toEqual([{ source: 'uiColumnMoved', finished: true, toIndex: 2, column: null, columns: ['h', 'a'] }]);
    }
  });

  test('splices full order around interior hidden columns during UI moves', async ({ page }) => {
    const defs = [
      { colId: 'a', headerName: 'A' },
      { colId: 'h', headerName: 'Hidden', hide: true },
      { colId: 'b', headerName: 'B', suppressMovable: true },
      { colId: 'c', headerName: 'C' },
    ];
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, defs);
      await drag(page, await handle(page, side, 'a'), header(side, 'c'));
      expect(await order(page), `${side} dragged`).toEqual(['h', 'b', 'c', 'a']);
      expect(await page.evaluate(() => (window as unknown as R27Window).__moves), `${side} first move`)
        .toEqual([{ source: 'uiColumnMoved', finished: true, toIndex: 3, column: 'a', columns: ['a'] }]);
      await expect.poll(() => visualHeaderOrder(page, side), { message: `${side} visible`, timeout: 3000 })
        .toEqual(['b', 'c', 'a']);
      await page.evaluate(() => { (window as unknown as R27Window).__moves = []; });
      await drag(page, await handle(page, side, 'c'), header(side, 'b'), 0.2);
      expect(await order(page), `${side} second drag`).toEqual(['h', 'c', 'b', 'a']);
      expect(await page.evaluate(() => (window as unknown as R27Window).__moves), `${side} second move`)
        .toEqual([{ source: 'uiColumnMoved', finished: true, toIndex: 1, column: 'c', columns: ['c'] }]);
      await page.evaluate(() => (window as unknown as R27Window).__api.setColumnsVisible(['h'], true));
      await page.waitForTimeout(200);
      expect(await order(page), `${side} unhidden`).toEqual(['h', 'c', 'b', 'a']);
      await expect.poll(() => visualHeaderOrder(page, side), { message: `${side} DOM`, timeout: 3000 })
        .toEqual(['h', 'c', 'b', 'a']);
    }
  });

  test('shows drops on locked targets and emits one final source move', async ({ page }) => {
    const defs = [
      { colId: 'a', headerName: 'A', suppressMovable: true },
      { colId: 'b', headerName: 'B' },
      { colId: 'c', headerName: 'C' },
    ];
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, defs);
      const during = await drag(page, await handle(page, side, 'c'), header(side, 'a'), 0.2,
        side === 'opengrid' ? () => page.locator(header(side, 'a')).getAttribute('data-og-col-drop') : undefined);
      if (side === 'opengrid') expect(during).toBe('before');
      expect(await order(page), side).toEqual(['c', 'a', 'b']);
      const moves = await page.evaluate(() => (window as unknown as R27Window).__moves);
      expect(moves, side).toEqual([{
        source: 'uiColumnMoved', finished: true, toIndex: 0, column: 'c', columns: ['c'],
      }]);
    }
  });
});

test('M7 round-28 group move events use current leaf order', async ({ page }) => {
  const defs = [
    { headerName: 'G1', children: [{ colId: 'a' }, { colId: 'b' }] },
    { headerName: 'G2', children: [{ colId: 'c' }, { colId: 'd' }] },
  ];
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, defs);
    const g1 = side === 'opengrid'
      ? '.og-header-row:first-child [role="columnheader"]:has-text("G1")'
      : '.ag-header-group-cell:has-text("G1")';
    const g2 = side === 'opengrid'
      ? '.og-header-row:first-child [role="columnheader"]:has-text("G2")'
      : '.ag-header-group-cell:has-text("G2")';
    const grip = `${g1} .og-column-grip`;
    const from = side === 'opengrid' && await page.locator(grip).count() ? grip : g1;
    await drag(page, from, g2);
    await page.evaluate(() => { (window as unknown as R27Window).__moves = []; });
    await drag(page, await handle(page, side, 'b'), header(side, 'a'), 0.2);
    expect(await order(page), `${side} leaf reorder`).toEqual(['c', 'd', 'b', 'a']);
    await page.evaluate(() => { (window as unknown as R27Window).__moves = []; });
    await drag(page, from, g2, 0.2);
    expect(await order(page), `${side} group before`).toEqual(['b', 'a', 'c', 'd']);
    expect(await page.evaluate(() => (window as unknown as R27Window).__moves), side).toEqual([{
      source: 'uiColumnMoved', finished: true, toIndex: 0, column: null, columns: ['b', 'a'],
    }]);
  }
});

test('M7 round-27 chooser tree items support focus and row keyboard toggles', async ({ page }) => {
  const defs = [
    {
      headerName: 'Grp',
      children: [
        { colId: 'a', headerName: 'FreeA' },
        { colId: 'b', headerName: 'LockB', lockVisible: true },
      ],
    },
    { headerName: 'AllLock', children: [{ colId: 'c', headerName: 'LockC', lockVisible: true }] },
  ];
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, defs);
    await page.evaluate(() => (window as unknown as R27Window).__api.showColumnChooser());
    await page.waitForTimeout(250);
    const tabIndexes = await page.evaluate(() => Array.from(document.querySelectorAll('[role="dialog"] [role="treeitem"]'))
      .map(row => [row.getAttribute('tabindex'), row.querySelector('input[type="checkbox"]')?.getAttribute('tabindex')]));
    expect(tabIndexes.every(pair => pair[0] === '-1' && pair[1] === '-1'), side).toBe(true);

    const group = page.locator('[role="dialog"] [role="treeitem"][aria-label^="Grp"]');
    const search = page.locator('[role="dialog"] input[aria-label="Search columns"]');
    await search.focus();
    await page.keyboard.press('Tab');
    await expect(group, `${side} Tab enters tree`).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('[role="dialog"] [role="treeitem"][aria-label^="FreeA"]'),
      `${side} ArrowDown enters first leaf`).toBeFocused();

    const checkbox = page.locator('[role="dialog"] [role="treeitem"][aria-label^="FreeA"] input[type="checkbox"]');
    await checkbox.focus();
    await page.keyboard.press('Space');
    await page.waitForTimeout(150);
    const hiddenA = () => state(page).then(columns => columns.find(column => column.colId === 'a')?.hide === true);
    expect(await hiddenA(), `${side} checkbox Space`).toBe(true);
    await page.keyboard.press('Space');
    await page.waitForTimeout(150);
    expect(await hiddenA(), `${side} checkbox restore`).toBe(false);

    await search.focus();
    await page.keyboard.type('Free');
    await page.waitForTimeout(350);
    await page.keyboard.press('Tab');
    const clear = page.locator('[role="dialog"] button[aria-label="Clear"]');
    await expect(clear, `${side} search Tab preserves Clear`).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(group, `${side} Clear Tab enters tree`).toBeFocused();
    await clear.click();

    await group.focus();
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(150);
    expect(await group.getAttribute('aria-expanded'), `${side} ArrowLeft`).toBe('false');
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(150);
    expect(await group.getAttribute('aria-expanded'), `${side} ArrowRight`).toBe('true');
    await page.keyboard.press('Space');
    await page.waitForTimeout(150);
    expect(await hiddenA(), `${side} row Space`).toBe(true);

    const groupCheckbox = group.locator('input[type="checkbox"]');
    await groupCheckbox.focus();
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(150);
    expect(await group.getAttribute('aria-expanded'), `${side} checkbox ArrowLeft`).toBe('false');
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(150);
    expect(await group.getAttribute('aria-expanded'), `${side} checkbox ArrowRight`).toBe('true');
    await group.focus();
    await page.keyboard.press('Tab');
    const guard = side === 'opengrid' ? '.og-chooser-tab-guard' : '.ag-tab-guard-bottom';
    await expect(page.locator(`[role="dialog"] ${guard}`).last(), `${side} tree Tab reaches bottom guard`).toBeFocused();

    await page.evaluate(() => { const api = (window as unknown as R27Window).__api; api.hideColumnChooser(); api.showColumnChooser({ suppressColumnFilter: true }); });
    await page.waitForTimeout(250);
    const selectAll = page.locator('[role="dialog"] input[aria-label="Toggle All Columns Visibility"]');
    await selectAll.focus();
    await page.keyboard.press('Tab');
    await expect(group, `${side} suppressed filter Tab enters tree`).toBeFocused();

    await page.evaluate(() => {
      const api = (window as unknown as R27Window).__api; api.hideColumnChooser();
      api.showColumnChooser({ suppressColumnFilter: true, suppressColumnSelectAll: true, suppressColumnExpandAll: true });
    });
    await page.waitForTimeout(250);
    const close = page.locator('[role="dialog"] button[aria-label="Close"]');
    await close.focus();
    await page.keyboard.press('Tab');
    await expect(group, `${side} suppressed header Close Tab enters tree`).toBeFocused();
  }
});
