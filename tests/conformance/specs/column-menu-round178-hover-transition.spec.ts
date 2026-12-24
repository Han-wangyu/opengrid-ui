import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Round178Api {
  setGridOption(key: string, value: unknown): void;
  showColumnMenu(id: string): void;
  getColumnState(): Array<{ colId: string; pinned?: string | null }>;
}

interface Round178Window extends Window {
  __api: Round178Api;
  __actions: string[];
}

type MenuSeed = string | { name: string; disabled?: boolean; children?: MenuSeed[] };

const basicItems: MenuSeed[] = [
  'TopAct', 'separator',
  { name: 'Parent', children: ['ChildA', 'ChildB'] },
  'separator', 'BottomAct',
];
const disabledChildItems: MenuSeed[] = [
  'TopAct', 'separator',
  { name: 'Parent', children: [{ name: 'DisabledChild', disabled: true }, 'ChildB'] },
  'separator', 'BottomAct',
];
const twoParentItems: MenuSeed[] = [
  { name: 'ParentA', children: ['A1', 'A2'] },
  { name: 'ParentB', children: ['B1', 'B2'] },
  'BottomAct',
];

async function openMenu(page: Page, side: Side, kind: 'default' | 'basic' | 'disabledChild' | 'twoParents'): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 700 });
  await gotoSide(page, side);
  await page.evaluate((seeds) => {
    const host = window as unknown as Round178Window;
    host.__actions = [];
    const build = (seed: MenuSeed): unknown => {
      if (seed === 'separator') return seed;
      if (typeof seed === 'string') return { name: seed, action: () => host.__actions.push(seed) };
      if (seed.children) return { name: seed.name, subMenu: seed.children.map(build) };
      return { name: seed.name, disabled: seed.disabled, action: () => host.__actions.push(seed.name) };
    };
    if (seeds) host.__api.setGridOption('getColumnMenuItems', () => seeds.map(build));
    host.__api.showColumnMenu('name');
  }, kind === 'basic' ? basicItems : kind === 'disabledChild' ? disabledChildItems : kind === 'twoParents' ? twoParentItems : null);
  await page.waitForTimeout(200);
}

function item(page: Page, name: string) {
  return page.locator('[role="menuitem"], [role="menuitemradio"]').filter({ hasText: name }).first();
}

function menus(page: Page) {
  return page.locator('.og-column-menu, .ag-menu');
}

async function center(page: Page, name: string) {
  const box = await item(page, name).boundingBox();
  expect(box).not.toBeNull();
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
}

async function moveTo(page: Page, name: string): Promise<void> {
  const point = await center(page, name);
  await page.mouse.move(point.x, point.y);
}

async function openParent(page: Page, name = 'Parent', childFocused = false): Promise<void> {
  await moveTo(page, name);
  await page.waitForTimeout(400);
  if (childFocused) {
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(120);
  }
}

async function expectActions(page: Page, actions: string[]): Promise<void> {
  expect(await page.evaluate(() => (window as unknown as Round178Window).__actions)).toEqual(actions);
}

test.describe('M7 round-178 submenu hover grace transitions', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`preserves the default Pin submenu across a sibling diagonal (${side})`, async ({ page }) => {
      await openMenu(page, side, 'default');
      await openParent(page, 'Pin Column');
      const target = await center(page, 'Pin Right');
      await moveTo(page, 'Autosize This Column');
      await page.waitForTimeout(30);
      await page.mouse.move(target.x, target.y);
      await page.waitForTimeout(200);
      await expect(menus(page)).toHaveCount(2);
      await expect(item(page, 'Pin Right')).toBeFocused();
      await page.mouse.click(target.x, target.y);
      await page.waitForTimeout(150);
      expect(await page.evaluate(() => (window as unknown as Round178Window).__api.getColumnState()
        .find(column => column.colId === 'name')?.pinned ?? null)).toBe('right');
    });

    for (const childFocused of [false, true]) {
      test(`preserves ChildB across a BottomAct diagonal, childFocused=${childFocused} (${side})`, async ({ page }) => {
        await openMenu(page, side, 'basic');
        await openParent(page, 'Parent', childFocused);
        const target = await center(page, 'ChildB');
        await moveTo(page, 'BottomAct');
        await page.waitForTimeout(30);
        await page.mouse.move(target.x, target.y);
        await page.waitForTimeout(200);
        await expect(menus(page)).toHaveCount(2);
        await page.mouse.click(target.x, target.y);
        await page.waitForTimeout(150);
        await expectActions(page, ['ChildB']);
      });
    }

    test(`cancels outside dismissal when the pointer returns to ChildA (${side})`, async ({ page }) => {
      await openMenu(page, side, 'basic');
      await openParent(page);
      await page.mouse.move(10, 10);
      await page.waitForTimeout(30);
      await moveTo(page, 'ChildA');
      await page.waitForTimeout(200);
      await expect(menus(page)).toHaveCount(2);
      await expect(item(page, 'ChildA')).toBeFocused();
    });

    test(`cancels separator dismissal on entering a disabled child item (${side})`, async ({ page }) => {
      await openMenu(page, side, 'disabledChild');
      await openParent(page);
      await page.locator('.og-menu-separator, .ag-menu-separator').first().hover();
      await page.waitForTimeout(30);
      await moveTo(page, 'DisabledChild');
      await page.waitForTimeout(200);
      await expect(menus(page)).toHaveCount(2);
      const target = await center(page, 'ChildB');
      await page.mouse.click(target.x, target.y);
      await page.waitForTimeout(150);
      await expectActions(page, ['ChildB']);
    });

    test(`closes ParentA at 80ms and opens ParentB after the original hover delay (${side})`, async ({ page }) => {
      await openMenu(page, side, 'twoParents');
      await openParent(page, 'ParentA', true);
      await moveTo(page, 'ParentB');
      await page.waitForTimeout(150);
      await expect(menus(page)).toHaveCount(1);
      await expect(item(page, 'ParentA')).toHaveAttribute('aria-expanded', 'false');
      await expect(item(page, 'A1')).toHaveCount(0);
      await page.waitForTimeout(350);
      await expect(menus(page)).toHaveCount(2);
      await expect(item(page, 'ParentB')).toHaveAttribute('aria-expanded', 'true');
      await expect(item(page, 'B1')).toBeVisible();
    });

    test(`disarms stale A1 after switching from child-focused ParentA to ParentB (${side})`, async ({ page }) => {
      await openMenu(page, side, 'twoParents');
      await openParent(page, 'ParentA', true);
      const stale = await center(page, 'A1');
      await moveTo(page, 'ParentB');
      await page.waitForTimeout(150);
      await page.mouse.click(stale.x, stale.y);
      await page.waitForTimeout(150);
      await expectActions(page, []);
    });

    test(`settled enabled-sibling hover still closes the old child and activates once (${side})`, async ({ page }) => {
      await openMenu(page, side, 'basic');
      await openParent(page);
      await moveTo(page, 'BottomAct');
      await page.waitForTimeout(200);
      await expect(menus(page)).toHaveCount(1);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(150);
      await expectActions(page, ['BottomAct']);
    });
  }
});
