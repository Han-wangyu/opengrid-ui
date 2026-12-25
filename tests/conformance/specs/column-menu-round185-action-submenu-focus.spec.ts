import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Round185Api {
  setGridOption(key: string, value: unknown): void;
  showColumnMenu(id: string): void;
}

interface Round185Window extends Window {
  __api: Round185Api;
  __actions: string[];
}

type MenuSeed = string | {
  name: string;
  action?: boolean;
  sticky?: boolean;
  children?: MenuSeed[];
};

const twoLevels: MenuSeed[] = [
  {
    name: 'ParentA',
    children: [{ name: 'A1' }, { name: 'A2' }],
  },
  {
    name: 'ParentAct',
    action: true,
    sticky: true,
    children: [{ name: 'B1' }, { name: 'B2' }],
  },
  { name: 'BottomAct' },
];

const threeLevels: MenuSeed[] = [
  {
    name: 'ParentA',
    children: [
      {
        name: 'SubA',
        children: [{ name: 'AA1' }, { name: 'AA2' }],
      },
      {
        name: 'SubAct',
        action: true,
        sticky: true,
        children: [{ name: 'BB1' }],
      },
    ],
  },
  { name: 'BottomAct' },
];

async function openMenu(page: Page, side: Side, seeds: MenuSeed[]): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 700 });
  await gotoSide(page, side);
  await page.evaluate((items) => {
    const host = window as unknown as Round185Window;
    host.__actions = [];
    const build = (seed: Exclude<MenuSeed, string>): Record<string, unknown> => ({
      name: seed.name,
      ...(seed.sticky ? { suppressCloseOnSelect: true } : {}),
      ...(seed.action || !seed.children
        ? { action: () => host.__actions.push(seed.name) }
        : {}),
      ...(seed.children
        ? { subMenu: seed.children.map(child => typeof child === 'string' ? child : build(child)) }
        : {}),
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

async function clickDuringDeferredHover(page: Page, name: string): Promise<void> {
  const point = await center(page, name);
  await page.mouse.move(point.x, point.y);
  await page.waitForTimeout(20);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(15);
}

async function expectActive(page: Page, text: string): Promise<void> {
  const active = await page.evaluate(() => ({
    role: document.activeElement?.getAttribute('role'),
    text: document.activeElement?.getAttribute('role')?.startsWith('menuitem')
      ? document.activeElement.textContent?.replace(/[▶▸▾✕]/g, '').trim() ?? null
      : null,
  }));
  expect(active.text, `active role ${active.role ?? 'none'}`).toBe(text);
}

async function expectHeaderFocus(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.activeElement?.getAttribute('role'))).toBe('columnheader');
}

async function expectMenus(page: Page, count: number): Promise<void> {
  expect(await page.locator('.og-column-menu, .ag-menu').count()).toBe(count);
}

async function expectActions(page: Page, actions: string[]): Promise<void> {
  expect(await page.evaluate(() => (window as unknown as Round185Window).__actions)).toEqual(actions);
}

test.describe('M7 round-185 action-submenu clicks preserve deferred focus', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`L1-focused action+submenu click survives pointer leave and activates A1 (${side})`, async ({ page }) => {
      await openMenu(page, side, twoLevels);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(100);
      await clickDuringDeferredHover(page, 'ParentAct');
      await expectActive(page, 'A1');
      await expectActions(page, ['ParentAct']);
      await page.mouse.move(10, 10);
      await page.waitForTimeout(160);
      await expectMenus(page, 2);
      await expectActive(page, 'A1');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectMenus(page, 0);
      await expectHeaderFocus(page);
      await expectActions(page, ['ParentAct', 'A1']);
    });

    test(`Enter immediately after action+submenu click activates A1 once (${side})`, async ({ page }) => {
      await openMenu(page, side, twoLevels);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(100);
      await clickDuringDeferredHover(page, 'ParentAct');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectMenus(page, 0);
      await expectHeaderFocus(page);
      await expectActions(page, ['ParentAct', 'A1']);
    });

    test(`hover-open parent retains focus after action+submenu click (${side})`, async ({ page }) => {
      await openMenu(page, side, twoLevels);
      await moveTo(page, 'ParentA', 400);
      await expectMenus(page, 2);
      await clickDuringDeferredHover(page, 'ParentAct');
      await expectActive(page, 'ParentA');
      await expectActions(page, ['ParentAct']);
    });

    test(`three-level action+submenu click preserves L2 focus and AA1 activation (${side})`, async ({ page }) => {
      await openMenu(page, side, threeLevels);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(100);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(100);
      await clickDuringDeferredHover(page, 'SubAct');
      await expectActive(page, 'AA1');
      await page.mouse.move(10, 10);
      await page.waitForTimeout(160);
      await expectMenus(page, 3);
      await expectActive(page, 'AA1');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectMenus(page, 0);
      await expectHeaderFocus(page);
      await expectActions(page, ['SubAct', 'AA1']);
    });
  }
});
