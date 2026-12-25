import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Round183Api {
  setGridOption(key: string, value: unknown): void;
  showColumnMenu(id: string): void;
}

interface Round183Window extends Window {
  __api: Round183Api;
  __actions: string[];
}

type MenuSeed = string | {
  name: string;
  children?: MenuSeed[];
};

const twoLevels: MenuSeed[] = [
  {
    name: 'ParentA',
    children: [{ name: 'A1' }, 'separator', { name: 'A2' }],
  },
  'separator',
  { name: 'BottomAct' },
];

const threeLevels: MenuSeed[] = [
  {
    name: 'ParentA',
    children: [
      { name: 'SubA', children: [{ name: 'AA1' }, { name: 'AA2' }] },
      'separator',
      { name: 'A2' },
    ],
  },
  'separator',
  { name: 'BottomAct' },
];

async function openMenu(page: Page, side: Side, seeds: MenuSeed[]): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 700 });
  await gotoSide(page, side);
  await page.evaluate((items) => {
    const host = window as unknown as Round183Window;
    host.__actions = [];
    const build = (seed: Exclude<MenuSeed, string>): Record<string, unknown> => ({
      name: seed.name,
      ...(seed.children
        ? { subMenu: seed.children.map(child => typeof child === 'string' ? child : build(child)) }
        : { action: () => host.__actions.push(seed.name) }),
    });
    host.__api.setGridOption('getColumnMenuItems', () => items.map(seed => typeof seed === 'string' ? seed : build(seed)));
    host.__api.showColumnMenu('name');
  }, seeds);
  await page.waitForTimeout(150);
}

function item(page: Page, name: string) {
  return page.locator('[role="menuitem"], [role="menuitemradio"]').filter({ hasText: name }).first();
}

async function moveTo(page: Page, name: string, settle: number): Promise<void> {
  const target = item(page, name);
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.waitForTimeout(settle);
}

async function clickSeparator(page: Page, side: Side, menuIndex: number): Promise<void> {
  const point = await page.evaluate(({ currentSide, index }) => {
    const menus = [...document.querySelectorAll(currentSide === 'reference' ? '.ag-menu' : '.og-column-menu')];
    const separator = menus[index]?.querySelector(currentSide === 'reference' ? '.ag-menu-separator' : '.og-menu-separator');
    separator?.scrollIntoView({ block: 'center' });
    const rect = separator?.getBoundingClientRect();
    return rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null;
  }, { currentSide: side, index: menuIndex });
  expect(point).not.toBeNull();
  const hit = await page.evaluate(({ x, y }) => {
    const target = document.elementFromPoint(x, y);
    return {
      separator: target?.closest('.ag-menu-separator, .og-menu-separator') !== null,
      target: target?.outerHTML.slice(0, 240) ?? null,
    };
  }, point!);
  expect(hit, `separator in menu ${menuIndex}`).toMatchObject({ separator: true });
  await page.mouse.click(point!.x, point!.y);
}

async function expectActiveBody(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('BODY');
}

async function expectMenus(page: Page, count: number): Promise<void> {
  expect(await page.locator('.og-column-menu, .ag-menu').count()).toBe(count);
}

async function expectNoActions(page: Page): Promise<void> {
  expect(await page.evaluate(() => (window as unknown as Round183Window).__actions)).toEqual([]);
}

test.describe('M7 round-183 separator click cancels descendant hover ownership', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`root separator closes hover-open child and prevents later keys (${side})`, async ({ page }) => {
      await openMenu(page, side, twoLevels);
      await moveTo(page, 'ParentA', 400);
      await expectMenus(page, 2);
      await clickSeparator(page, side, 0);
      await page.waitForTimeout(20);
      await expectMenus(page, 1);
      await expectActiveBody(page);
      await page.waitForTimeout(160);
      await expectMenus(page, 1);
      await expectActiveBody(page);
      await page.keyboard.press('Enter');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectMenus(page, 1);
      await expectNoActions(page);
    });

    test(`L1 separator closes hover-open L2 without timer focus restore (${side})`, async ({ page }) => {
      await openMenu(page, side, threeLevels);
      await moveTo(page, 'ParentA', 400);
      await moveTo(page, 'SubA', 400);
      await expectMenus(page, 3);
      await clickSeparator(page, side, 1);
      await page.waitForTimeout(20);
      await expectMenus(page, 2);
      await expectActiveBody(page);
      await page.waitForTimeout(160);
      await expectMenus(page, 2);
      await expectActiveBody(page);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectMenus(page, 2);
      await expectNoActions(page);
    });

    test(`root separator after BODY-focused child separator dismisses child once (${side})`, async ({ page }) => {
      await openMenu(page, side, twoLevels);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(100);
      await clickSeparator(page, side, 1);
      await page.waitForTimeout(140);
      await expectMenus(page, 2);
      await expectActiveBody(page);
      await clickSeparator(page, side, 0);
      await page.waitForTimeout(20);
      await expectMenus(page, 1);
      await expectActiveBody(page);
      await page.waitForTimeout(160);
      await expectMenus(page, 1);
      await expectActiveBody(page);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectMenus(page, 1);
      await expectNoActions(page);
    });

    test(`hovering root separator without clicking still dismisses child (${side})`, async ({ page }) => {
      await openMenu(page, side, twoLevels);
      await moveTo(page, 'ParentA', 400);
      await expectMenus(page, 2);
      const rootSeparator = await page.evaluate((currentSide) => {
        const menu = document.querySelector(currentSide === 'reference' ? '.ag-menu' : '.og-column-menu');
        const separator = menu?.querySelector(currentSide === 'reference' ? '.ag-menu-separator' : '.og-menu-separator');
        const rect = separator?.getBoundingClientRect();
        return rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null;
      }, side);
      expect(rootSeparator).not.toBeNull();
      await page.mouse.move(rootSeparator!.x, rootSeparator!.y);
      await page.waitForTimeout(180);
      await expectMenus(page, 1);
      expect(await page.evaluate(() => document.activeElement?.textContent)).toContain('ParentA');
    });
  }
});
