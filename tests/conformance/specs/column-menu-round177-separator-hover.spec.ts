import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Round177Api {
  setGridOption(key: string, value: unknown): void;
  showColumnMenu(id: string): void;
}

interface Round177Window extends Window {
  __api: Round177Api;
  __actions: string[];
}

type MenuSeed = string | { name: string; children?: MenuSeed[] };

const customItems: MenuSeed[] = [
  'TopAct',
  'separator',
  { name: 'Parent', children: ['ChildA', 'ChildB'] },
  'separator',
  'BottomAct',
];

const nestedItems: MenuSeed[] = [
  'L0Top',
  'separator',
  {
    name: 'L0Parent',
    children: [
      'L1Top',
      'separator',
      { name: 'L1Parent', children: ['L2ItemA', 'L2ItemB'] },
      'L1Bottom',
    ],
  },
  'L0Bottom',
];

async function openMenu(page: Page, side: Side, kind: 'default' | 'custom' | 'nested'): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 700 });
  await gotoSide(page, side);
  await page.evaluate((seeds) => {
    const host = window as unknown as Round177Window;
    host.__actions = [];
    const build = (seed: MenuSeed): unknown => {
      if (seed === 'separator') return seed;
      if (typeof seed === 'string') {
        return { name: seed, action: () => host.__actions.push(seed) };
      }
      if (seed.children) return { name: seed.name, subMenu: seed.children.map(build) };
      return { name: seed.name, action: () => host.__actions.push(seed.name) };
    };
    if (seeds !== null) host.__api.setGridOption('getColumnMenuItems', () => seeds.map(build));
    host.__api.showColumnMenu('name');
  }, kind === 'custom' ? customItems : kind === 'nested' ? nestedItems : null);
  await page.waitForTimeout(200);
}

function item(page: Page, name: string) {
  return page.locator('[role="menuitem"], [role="menuitemradio"]').filter({ hasText: name }).first();
}

function separators(page: Page) {
  return page.locator('.og-menu-separator, .ag-menu-separator');
}

async function expectActions(page: Page, actions: string[]): Promise<void> {
  expect(await page.evaluate(() => (window as unknown as Round177Window).__actions)).toEqual(actions);
}

test.describe('M7 round-177 separator hover closes parent-owned submenus', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`closes the default Pin submenu on separator hover (${side})`, async ({ page }) => {
      await openMenu(page, side, 'default');
      const parent = item(page, 'Pin Column');
      await parent.hover();
      await page.waitForTimeout(450);
      await expect(page.locator('[role="menu"]')).toHaveCount(2);

      await separators(page).nth(1).hover();
      await page.waitForTimeout(30);
      await expect(page.locator('[role="menu"]')).toHaveCount(2);
      await page.waitForTimeout(150);
      await expect(page.locator('[role="menu"]')).toHaveCount(1);
      await expect(parent).toHaveAttribute('aria-expanded', 'false');
      await expect(parent).toBeFocused();
    });

    for (const entry of ['hover', 'click'] as const) {
      test(`closes a ${entry}-opened custom submenu and disarms stale child coordinates (${side})`, async ({ page }) => {
        await openMenu(page, side, 'custom');
        const parent = item(page, 'Parent');
        if (entry === 'hover') {
          await parent.hover();
          await page.waitForTimeout(450);
        } else {
          await parent.click();
          await page.waitForTimeout(200);
        }
        const child = item(page, 'ChildA');
        await expect(child).toBeVisible();
        const box = await child.boundingBox();
        expect(box).not.toBeNull();

        await separators(page).first().hover();
        await page.waitForTimeout(400);
        await expect(page.locator('[role="menu"]')).toHaveCount(1);
        await expect(parent).toHaveAttribute('aria-expanded', 'false');
        await expect(parent).toBeFocused();

        await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
        await page.waitForTimeout(150);
        await expectActions(page, []);
      });
    }

    test(`preserves a child-focused submenu on separator hover (${side})`, async ({ page }) => {
      await openMenu(page, side, 'custom');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowRight');
      const childA = item(page, 'ChildA');
      const childB = item(page, 'ChildB');
      await expect(childA).toBeFocused();

      await separators(page).first().hover();
      await page.waitForTimeout(400);
      await expect(page.locator('[role="menu"]')).toHaveCount(2);
      await expect(childA).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(childB).toBeFocused();
      await page.keyboard.press('Enter');
      await page.waitForTimeout(150);
      await expectActions(page, ['ChildB']);
    });

    test(`closes only the affected nested L2 submenu (${side})`, async ({ page }) => {
      await openMenu(page, side, 'nested');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowRight');
      const parent = item(page, 'L1Parent');
      await parent.hover();
      await page.waitForTimeout(450);
      await expect(page.locator('[role="menu"]')).toHaveCount(3);

      await separators(page).nth(1).hover();
      await page.waitForTimeout(400);
      await expect(page.locator('[role="menu"]')).toHaveCount(2);
      await expect(parent).toHaveAttribute('aria-expanded', 'false');
      await expect(parent).toBeFocused();
    });
  }
});
