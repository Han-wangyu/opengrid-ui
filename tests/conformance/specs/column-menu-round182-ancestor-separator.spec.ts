import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Round182Api {
  setGridOption(key: string, value: unknown): void;
  showColumnMenu(id: string): void;
}

interface Round182Window extends Window {
  __api: Round182Api;
  __actions: string[];
}

type MenuSeed = string | {
  name: string;
  disabled?: boolean;
  children?: MenuSeed[];
};

const twoLevels: MenuSeed[] = [
  { name: 'ParentA', children: [{ name: 'A1' }, { name: 'A2' }] },
  { name: 'DisRoot', disabled: true },
  { name: 'BottomAct' },
];
const threeLevels: MenuSeed[] = [
  {
    name: 'ParentA',
    children: [
      { name: 'SubA', children: [{ name: 'AA1' }, { name: 'AA2' }] },
      { name: 'DisSub', disabled: true },
      { name: 'A2' },
    ],
  },
  { name: 'Bottom1' },
  { name: 'Bottom2' },
  { name: 'Bottom3' },
  { name: 'Bottom4' },
  { name: 'DisRoot', disabled: true },
  { name: 'BottomAct' },
];
const separators: MenuSeed[] = [
  {
    name: 'ParentA',
    children: [{ name: 'A1' }, 'separator', { name: 'A2' }, { name: 'A3' }],
  },
  'separator',
  { name: 'BottomAct' },
];

async function openMenu(page: Page, side: Side, seeds: MenuSeed[]): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 700 });
  await gotoSide(page, side);
  await page.evaluate((items) => {
    const host = window as unknown as Round182Window;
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
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
}

async function moveTo(page: Page, name: string, settle = 100): Promise<void> {
  const point = await center(page, name);
  await page.mouse.move(point.x, point.y);
  await page.waitForTimeout(settle);
}

async function clickItem(page: Page, name: string): Promise<void> {
  const point = await center(page, name);
  const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)
    ?.closest('[role^="menuitem"]')?.textContent ?? null, point);
  expect(hit, `pointer target for ${name}`).toContain(name);
  await page.mouse.click(point.x, point.y);
  await page.waitForTimeout(120);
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
  await page.waitForTimeout(120);
}

async function openThreeLevels(page: Page): Promise<void> {
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(80);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(300);
}

async function active(page: Page): Promise<{ tag: string; text: string | null }> {
  return page.evaluate(() => ({
    tag: document.activeElement?.tagName ?? 'NONE',
    text: document.activeElement?.getAttribute('role')?.startsWith('menuitem')
      ? document.activeElement.textContent?.replace(/[▶▸▾✕]/g, '').trim() ?? null
      : null,
  }));
}

async function expectActive(page: Page, text: string | null): Promise<void> {
  const state = await active(page);
  if (text === null) expect(state.tag).toBe('BODY');
  else expect(state.text).toBe(text);
}

async function expectMenus(page: Page, count: number): Promise<void> {
  await expect(page.locator('.og-column-menu, .ag-menu')).toHaveCount(count);
}

async function expectActions(page: Page, actions: string[]): Promise<void> {
  expect(await page.evaluate(() => (window as unknown as Round182Window).__actions)).toEqual(actions);
}

async function expectDismissedExpandedState(page: Page, side: Side, name: string): Promise<void> {
  // REF keeps stale aria-expanded=true after this outside-descendant dismissal.
  await expect(item(page, name)).toHaveAttribute('aria-expanded', side === 'reference' ? 'true' : 'false');
}

test.describe('M7 round-182 ancestor disabled focus and separator blur', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`L1 to root disabled restores ParentA and reopens A1 (${side})`, async ({ page }) => {
      await openMenu(page, side, twoLevels);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(80);
      await clickItem(page, 'DisRoot');
      await expectMenus(page, 1);
      await expectActive(page, 'ParentA');
      await expectDismissedExpandedState(page, side, 'ParentA');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectMenus(page, 2);
      await expectActive(page, 'A1');
    });

    test(`L2 to L1 disabled restores SubA and reopens AA1 (${side})`, async ({ page }) => {
      await openMenu(page, side, threeLevels);
      await openThreeLevels(page);
      await clickItem(page, 'DisSub');
      await expectMenus(page, 2);
      await expectActive(page, 'SubA');
      await expectDismissedExpandedState(page, side, 'SubA');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectMenus(page, 3);
      await expectActive(page, 'AA1');
    });

    test(`L2 to root disabled collapses both descendants (${side})`, async ({ page }) => {
      await openMenu(page, side, threeLevels);
      await openThreeLevels(page);
      await clickItem(page, 'DisRoot');
      await expectMenus(page, 1);
      await expectActive(page, 'ParentA');
      await expectDismissedExpandedState(page, side, 'ParentA');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectMenus(page, 2);
      await expectActive(page, 'SubA');
    });

    test(`same-layer disabled click retains disabled focus (${side})`, async ({ page }) => {
      await openMenu(page, side, twoLevels);
      await clickItem(page, 'DisRoot');
      await expectMenus(page, 1);
      await expectActive(page, 'DisRoot');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(80);
      await expectActions(page, []);
      await expectMenus(page, 1);
    });

    test(`hover-opened child separator closes that child and blurs (${side})`, async ({ page }) => {
      await openMenu(page, side, separators);
      await moveTo(page, 'ParentA', 400);
      await clickSeparator(page, side, 1);
      await expectMenus(page, 1);
      await expectActive(page, null);
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(80);
      await expectActions(page, []);
      await expectMenus(page, 1);
    });

    for (const entry of ['keyboard', 'pointer'] as const) {
      test(`focused child separator keeps the child open, entry=${entry} (${side})`, async ({ page }) => {
        await openMenu(page, side, separators);
        if (entry === 'keyboard') {
          await page.keyboard.press('ArrowRight');
          await page.waitForTimeout(80);
        } else {
          await moveTo(page, 'ParentA', 400);
          await moveTo(page, 'A1', 100);
        }
        await clickSeparator(page, side, 1);
        await expectMenus(page, 2);
        await expectActive(page, null);
        await page.keyboard.press('ArrowUp');
        await page.keyboard.press('Enter');
        await page.waitForTimeout(80);
        await expectActions(page, []);
        await expectMenus(page, 2);
      });
    }

    test(`root separator with child focus collapses the child and blurs (${side})`, async ({ page }) => {
      await openMenu(page, side, separators);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(80);
      await clickSeparator(page, side, 0);
      await expectMenus(page, 1);
      await expectActive(page, null);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(80);
      await expectActions(page, []);
      await expectMenus(page, 1);
    });

    test(`root separator without descendants disables further key activation (${side})`, async ({ page }) => {
      await openMenu(page, side, separators);
      await clickSeparator(page, side, 0);
      await expectMenus(page, 1);
      await expectActive(page, null);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(80);
      await expectActions(page, []);
      await expectMenus(page, 1);
    });
  }
});
