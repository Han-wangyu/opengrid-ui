import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Round184Api {
  setGridOption(key: string, value: unknown): void;
  showColumnMenu(id: string): void;
}

interface Round184Window extends Window {
  __api: Round184Api;
  __actions: string[];
}

type MenuSeed = string | {
  name: string;
  disabled?: boolean;
  children?: MenuSeed[];
};

const twoLevels: MenuSeed[] = [
  {
    name: 'ParentA',
    children: [{ name: 'A1' }, 'separator', { name: 'A2' }],
  },
  { name: 'DisRoot', disabled: true },
  { name: 'BottomAct' },
];

const threeLevels: MenuSeed[] = [
  {
    name: 'ParentA',
    children: [
      { name: 'SubA', children: [{ name: 'AA1' }, { name: 'AA2' }] },
      { name: 'DisL1', disabled: true },
      { name: 'A2' },
    ],
  },
  { name: 'BottomAct' },
];

async function openMenu(page: Page, side: Side, seeds: MenuSeed[]): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 700 });
  await gotoSide(page, side);
  await page.evaluate((items) => {
    const host = window as unknown as Round184Window;
    host.__actions = [];
    const build = (seed: Exclude<MenuSeed, string>): Record<string, unknown> => ({
      name: seed.name,
      ...(seed.disabled ? { disabled: true } : {}),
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

async function center(page: Page, name: string): Promise<{ x: number; y: number }> {
  const target = item(page, name);
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  expect(box).not.toBeNull();
  const point = { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
  const hit = await page.evaluate(({ x, y, text }) => document.elementFromPoint(x, y)
    ?.closest('[role^="menuitem"]')?.textContent?.includes(text) ?? false, { ...point, text: name });
  expect(hit, `pointer target for ${name}`).toBe(true);
  return point;
}

async function moveTo(page: Page, name: string, settle: number): Promise<void> {
  const point = await center(page, name);
  await page.mouse.move(point.x, point.y);
  await page.waitForTimeout(settle);
}

async function clickItem(page: Page, name: string): Promise<void> {
  const point = await center(page, name);
  await page.mouse.click(point.x, point.y);
}

async function clickSeparator(page: Page, side: Side, menuIndex: number): Promise<void> {
  const point = await page.evaluate(({ currentSide, index }) => {
    const menus = [...document.querySelectorAll(currentSide === 'reference' ? '.ag-menu' : '.og-column-menu')];
    const separator = menus[index]?.querySelector(currentSide === 'reference' ? '.ag-menu-separator' : '.og-menu-separator');
    const rect = separator?.getBoundingClientRect();
    return rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null;
  }, { currentSide: side, index: menuIndex });
  expect(point).not.toBeNull();
  await page.mouse.click(point!.x, point!.y);
}

async function expectActive(page: Page, text: string | null): Promise<void> {
  const active = await page.evaluate(() => ({
    tag: document.activeElement?.tagName,
    text: document.activeElement?.getAttribute('role')?.startsWith('menuitem')
      ? document.activeElement.textContent?.replace(/[▶▸▾✕]/g, '').trim() ?? null
      : null,
  }));
  if (text === null) expect(active.tag).toBe('BODY');
  else expect(active.text).toBe(text);
}

async function expectMenus(page: Page, count: number): Promise<void> {
  expect(await page.locator('.og-column-menu, .ag-menu').count()).toBe(count);
}

async function expectActions(page: Page, actions: string[]): Promise<void> {
  expect(await page.evaluate(() => (window as unknown as Round184Window).__actions)).toEqual(actions);
}

async function expectExpanded(page: Page, side: Side, name: string): Promise<void> {
  await expect(item(page, name)).toHaveAttribute('aria-expanded', side === 'reference' ? 'true' : 'false');
}

test.describe('M7 round-184 disabled clicks cancel descendant hover timers', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`root disabled click closes hover-open child and retains disabled focus (${side})`, async ({ page }) => {
      await openMenu(page, side, twoLevels);
      await moveTo(page, 'ParentA', 400);
      await expectMenus(page, 2);
      await clickItem(page, 'DisRoot');
      await page.waitForTimeout(20);
      await expectMenus(page, 1);
      await expectActive(page, 'DisRoot');
      await expectExpanded(page, side, 'ParentA');
      await page.waitForTimeout(160);
      await expectMenus(page, 1);
      await expectActive(page, 'DisRoot');
      await page.keyboard.press('Enter');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectMenus(page, 1);
      await expectActive(page, 'DisRoot');
      await expectActions(page, []);
    });

    test(`L1 disabled click closes hover-open L2 and retains disabled focus (${side})`, async ({ page }) => {
      await openMenu(page, side, threeLevels);
      await moveTo(page, 'ParentA', 400);
      await moveTo(page, 'SubA', 400);
      await expectMenus(page, 3);
      await clickItem(page, 'DisL1');
      await page.waitForTimeout(20);
      await expectMenus(page, 2);
      await expectActive(page, 'DisL1');
      await expectExpanded(page, side, 'SubA');
      await page.waitForTimeout(160);
      await expectMenus(page, 2);
      await expectActive(page, 'DisL1');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectMenus(page, 2);
      await expectActive(page, 'DisL1');
      await expectActions(page, []);
    });

    test(`BODY-focused ancestor disabled click restores ParentA without timer reopen (${side})`, async ({ page }) => {
      await openMenu(page, side, twoLevels);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(100);
      await clickSeparator(page, side, 1);
      await page.waitForTimeout(60);
      await expectActive(page, null);
      await clickItem(page, 'DisRoot');
      await page.waitForTimeout(20);
      await expectMenus(page, 1);
      await expectActive(page, 'ParentA');
      await expectExpanded(page, side, 'ParentA');
      await page.waitForTimeout(160);
      await expectMenus(page, 1);
      await expectActive(page, 'ParentA');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectMenus(page, 2);
      await expectActive(page, 'A1');
    });

    test(`hovering a disabled item without clicking still restores ParentA (${side})`, async ({ page }) => {
      await openMenu(page, side, twoLevels);
      await moveTo(page, 'ParentA', 400);
      await expectMenus(page, 2);
      await moveTo(page, 'DisRoot', 180);
      await expectMenus(page, 1);
      await expectActive(page, 'ParentA');
    });
  }
});
