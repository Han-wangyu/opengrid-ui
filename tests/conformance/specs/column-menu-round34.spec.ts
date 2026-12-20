import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

type Def = Record<string, unknown>;
interface ColumnState { colId: string; sort: 'asc' | 'desc' | null; sortIndex: number | null }
interface Api {
  setGridOption(key: string, value: unknown): void;
  getColumnState(): ColumnState[];
  showColumnChooser(): void;
}
interface SortWindow extends Window { __api: Api }

async function load(page: Page, side: Side, defs: Def[]): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.evaluate(columns => (window as unknown as SortWindow).__api.setGridOption('columnDefs', columns), defs);
  await page.waitForTimeout(200);
}

async function clickHeader(page: Page, label: string): Promise<void> {
  const header = page.locator(`[role="columnheader"]:has-text("${label}")`).first();
  const box = await header.boundingBox();
  if (!box) throw new Error(`Missing header ${label}`);
  await page.mouse.click(box.x + 40, box.y + box.height / 2);
}

async function expectSort(page: Page, id: string, sort: 'asc' | 'desc' | null): Promise<void> {
  await expect.poll(() => page.evaluate(columnId => {
    const column = (window as unknown as SortWindow).__api.getColumnState().find(item => item.colId === columnId);
    return { sort: column?.sort ?? null, sortIndex: column?.sortIndex ?? null };
  }, id)).toEqual(sort === null ? { sort: null, sortIndex: null } : { sort, sortIndex: 0 });
}

test('M7 round-34 chooser Home and End focus first and last rendered treeitems', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [
      { headerName: 'Grp1', children: [{ colId: 'a', headerName: 'FreeA' }, { colId: 'b', headerName: 'FreeB' }] },
      { headerName: 'Grp2', children: [{ colId: 'c', headerName: 'FreeC' }] },
    ]);
    await page.evaluate(() => (window as unknown as SortWindow).__api.showColumnChooser());
    await page.waitForTimeout(200);
    const item = (label: string) => page.locator(`[role="dialog"] [role="treeitem"][aria-label="${label}"]`);

    await item('FreeA Column').focus();
    await page.keyboard.press('End');
    await expect(item('FreeC Column'), side).toBeFocused();
    await page.keyboard.press('Home');
    await expect(item('Grp1 Column Group'), side).toBeFocused();

    await item('Grp2 Column Group').focus();
    await page.keyboard.press('ArrowLeft');
    await item('Grp1 Column Group').focus();
    await page.keyboard.press('End');
    await expect(item('Grp2 Column Group'), side).toBeFocused();
    await expect(item('Grp2 Column Group'), side).toHaveAttribute('aria-expanded', 'false');

    await item('FreeA Column').locator('input[type="checkbox"]').focus();
    await page.keyboard.press('End');
    await expect(item('Grp2 Column Group'), side).toBeFocused();
  }
});

test('M7 round-34 invalid sortingOrder entries act as unsorted stages', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [
      { colId: 'a', headerName: 'ColA', sortingOrder: ['bogus', 'desc'] },
      { colId: 'b', headerName: 'ColB', sortingOrder: ['asc', 'bogus'] },
    ]);

    for (const sort of ['desc', null, 'desc'] as const) {
      await clickHeader(page, 'ColA');
      await expectSort(page, 'a', sort);
    }
    for (const sort of ['asc', null, 'asc'] as const) {
      await clickHeader(page, 'ColB');
      await expectSort(page, 'b', sort);
    }
  }
});
