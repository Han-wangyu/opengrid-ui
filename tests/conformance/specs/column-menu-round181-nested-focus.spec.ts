import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Round181Api {
  setGridOption(key: string, value: unknown): void;
  showColumnMenu(id: string): void;
}

interface Round181Window extends Window {
  __api: Round181Api;
  __actions: string[];
}

interface MenuSeed {
  name: string;
  disabled?: boolean;
  children?: MenuSeed[];
}

const twoParents: MenuSeed[] = [
  { name: 'ParentA', children: [{ name: 'A1' }, { name: 'A2' }] },
  { name: 'ParentB', children: [{ name: 'B1' }, { name: 'B2' }] },
  { name: 'BottomAct' },
];
const threeLevels: MenuSeed[] = [
  {
    name: 'ParentA',
    children: [
      { name: 'SubA', children: [{ name: 'AA1' }, { name: 'AA2' }] },
      { name: 'A2' },
    ],
  },
  { name: 'BottomAct' },
];
const disabledChild: MenuSeed[] = [
  {
    name: 'ParentA',
    children: [{ name: 'A1' }, { name: 'DisA2', disabled: true }, { name: 'A3' }],
  },
  { name: 'BottomAct' },
];

async function openMenu(page: Page, side: Side, seeds: MenuSeed[]): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 700 });
  await gotoSide(page, side);
  await page.evaluate((items) => {
    const host = window as unknown as Round181Window;
    host.__actions = [];
    const build = (seed: MenuSeed): Record<string, unknown> => ({
      name: seed.name,
      ...(seed.disabled ? { disabled: true } : {}),
      ...(seed.children
        ? { subMenu: seed.children.map(build) }
        : { action: () => host.__actions.push(seed.name) }),
    });
    host.__api.setGridOption('getColumnMenuItems', () => items.map(build));
    host.__api.showColumnMenu('name');
  }, seeds);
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

async function moveTo(page: Page, name: string, settle = 100, uncoveredRightEdge = false): Promise<void> {
  const box = await item(page, name).boundingBox();
  expect(box).not.toBeNull();
  const point = {
    x: box!.x + (uncoveredRightEdge ? box!.width - 10 : box!.width / 2),
    y: box!.y + box!.height / 2,
  };
  if (uncoveredRightEdge) {
    const hit = await page.evaluate(({ x, y, text }) => document.elementFromPoint(x, y)
      ?.closest('[role^="menuitem"]')?.textContent?.includes(text) ?? false, { ...point, text: name });
    expect(hit, `uncovered pointer target for ${name}`).toBe(true);
  }
  await page.mouse.move(point.x, point.y);
  await page.waitForTimeout(settle);
}

async function clickItem(page: Page, name: string): Promise<void> {
  const point = await center(page, name);
  await page.mouse.click(point.x, point.y);
  await page.waitForTimeout(100);
}

async function activeText(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const active = document.activeElement;
    if (!active?.getAttribute('role')?.startsWith('menuitem')) return null;
    return active.textContent?.replace(/[▶▸▾✕]/g, '').trim() ?? null;
  });
}

async function expectActions(page: Page, actions: string[]): Promise<void> {
  expect(await page.evaluate(() => (window as unknown as Round181Window).__actions)).toEqual(actions);
}

async function openThreeLevelsWithKeyboard(page: Page): Promise<void> {
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(80);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(80);
}

test.describe('M7 round-181 nested hover and focus ownership', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`uncovered L0 re-hover transfers focus and collapses L2 from keyboard opening (${side})`, async ({ page }) => {
      await openMenu(page, side, threeLevels);
      await openThreeLevelsWithKeyboard(page);
      await moveTo(page, 'ParentA', 400, true);
      await expect(menus(page)).toHaveCount(2);
      expect(await activeText(page)).toBe('ParentA');
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(40);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectActions(page, ['BottomAct']);
    });

    test(`uncovered L0 re-hover transfers focus and collapses L2 from pointer opening (${side})`, async ({ page }) => {
      await openMenu(page, side, threeLevels);
      await moveTo(page, 'ParentA', 400);
      await moveTo(page, 'SubA', 400);
      await moveTo(page, 'AA1', 80);
      await moveTo(page, 'ParentA', 400, true);
      await expect(menus(page)).toHaveCount(2);
      expect(await activeText(page)).toBe('ParentA');
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(40);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectActions(page, ['BottomAct']);
    });

    test(`two-level L0 re-hover still remounts the direct child (${side})`, async ({ page }) => {
      await openMenu(page, side, twoParents);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(80);
      await moveTo(page, 'ParentA', 400);
      expect(await activeText(page)).toBe('ParentA');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectActions(page, []);
      expect(await activeText(page)).toBe('A1');
    });

    test(`L1 re-hover with L2 open still remounts the direct child (${side})`, async ({ page }) => {
      await openMenu(page, side, threeLevels);
      await openThreeLevelsWithKeyboard(page);
      await moveTo(page, 'SubA', 400);
      expect(await activeText(page)).toBe('SubA');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectActions(page, []);
      expect(await activeText(page)).toBe('AA1');
    });

    for (const key of ['Escape', 'ArrowRightEnter'] as const) {
      test(`deferred sibling transition restores keyboard focus, key=${key} (${side})`, async ({ page }) => {
        await openMenu(page, side, twoParents);
        await moveTo(page, 'ParentA', 400);
        const parentB = await center(page, 'ParentB');
        await page.mouse.move(parentB.x, parentB.y);
        await page.waitForTimeout(25);
        await page.mouse.down();
        const a1 = await center(page, 'A1');
        await page.mouse.move(a1.x, a1.y);
        await page.waitForTimeout(40);
        await page.mouse.up();
        await page.waitForTimeout(40);
        await page.mouse.move(parentB.x, parentB.y);
        await page.waitForTimeout(400);
        expect(await activeText(page)).toBe('ParentB');
        if (key === 'Escape') {
          await page.keyboard.press('Escape');
          await page.waitForTimeout(100);
          await expect(menus(page)).toHaveCount(0);
        } else {
          await page.keyboard.press('ArrowRight');
          await page.waitForTimeout(80);
          await page.keyboard.press('Enter');
          await page.waitForTimeout(100);
          await expectActions(page, ['B1']);
        }
      });
    }

    test(`clicking disabled child from parent focus restores active A3 and Enter activates it (${side})`, async ({ page }) => {
      await openMenu(page, side, disabledChild);
      await moveTo(page, 'ParentA', 400);
      await moveTo(page, 'A3', 80);
      await moveTo(page, 'ParentA', 80);
      await clickItem(page, 'DisA2');
      expect(await activeText(page)).toBe('A3');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectActions(page, ['A3']);
    });

    test(`clicking disabled child from within the child keeps disabled focus and blocks Enter (${side})`, async ({ page }) => {
      await openMenu(page, side, disabledChild);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(80);
      await clickItem(page, 'DisA2');
      expect(await activeText(page)).toBe('DisA2');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectActions(page, []);
      await expect(menus(page)).toHaveCount(2);
    });
  }
});
