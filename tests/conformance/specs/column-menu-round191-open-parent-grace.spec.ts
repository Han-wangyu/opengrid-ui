import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Round191Api {
  setGridOption(key: string, value: unknown): void;
  showColumnMenu(id: string): void;
}

interface Round191Window extends Window {
  __api: Round191Api;
  __actions: string[];
}

type MenuSeed = string | { name: string; children?: MenuSeed[] };

function seeds(...names: string[]): MenuSeed[] {
  return names.map(name => ({ name }));
}

async function openMenu(page: Page, seeds: MenuSeed[]): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 700 });
  await page.evaluate((items) => {
    const host = window as unknown as Round191Window;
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
  const point = { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
  const hit = await page.evaluate(({ x, y, text }) => document.elementFromPoint(x, y)
    ?.closest('[role^="menuitem"]')?.textContent?.includes(text) ?? false, { ...point, text: name });
  expect(hit, `pointer target for ${name}`).toBe(true);
  await page.mouse.move(point.x, point.y);
  await page.waitForTimeout(settle);
}

async function state(page: Page): Promise<{ focus: string | null; active: string | null; menus: number }> {
  return page.evaluate(() => {
    const text = (element: Element | null | undefined): string | null => element?.textContent
      ?.replace(/[▶▸▾✕]/g, '').trim() ?? null;
    const focused = document.activeElement?.matches('[role^="menuitem"]') ? document.activeElement : null;
    const layer = focused?.closest('.ag-menu, .og-column-menu');
    const active = layer ? [...layer.querySelectorAll('[role^="menuitem"]')]
      .find(element => /menu-option-(?:active|focus)(?:\s|$)/.test(element.getAttribute('class') ?? '')) : null;
    return {
      focus: text(focused),
      active: text(active),
      menus: document.querySelectorAll('.og-column-menu, .ag-menu').length,
    };
  });
}

async function expectState(page: Page, focus: string | null, active: string | null, menus: number): Promise<void> {
  expect(await state(page)).toEqual({ focus, active, menus });
}

async function expectActions(page: Page, actions: string[]): Promise<void> {
  expect(await page.evaluate(() => (window as unknown as Round191Window).__actions)).toEqual(actions);
}

const twoLevel: MenuSeed[] = [
  { name: 'ParentA', children: seeds('A1', 'A2') },
  ...seeds('ActB'),
];
const threeLevel: MenuSeed[] = [
  {
    name: 'ParentA',
    children: [
      { name: 'Sub1', children: seeds('AA1', 'AA2') },
      ...seeds('L1Act'),
    ],
  },
  ...seeds('ActB'),
];

async function openTwoLevelWithA1Focused(page: Page): Promise<void> {
  await openMenu(page, twoLevel);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(80);
  await expectState(page, 'A1', 'A1', 2);
}

test.describe('M7 round-191 open-parent hover grace', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`ArrowDown stays in the focused direct child during grace (${side})`, async ({ page }) => {
      await gotoSide(page, side);
      await openTwoLevelWithA1Focused(page);
      await moveTo(page, 'ParentA', 20);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(20);
      await expectState(page, 'A2', 'A2', 2);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectActions(page, ['A2']);
      await expectState(page, null, null, 0);
    });

    test(`Enter activates the focused child during grace (${side})`, async ({ page }) => {
      await gotoSide(page, side);
      await openTwoLevelWithA1Focused(page);
      await moveTo(page, 'ParentA', 20);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectActions(page, ['A1']);
      await expectState(page, null, null, 0);
    });

    test(`ArrowLeft closes the focused child during grace (${side})`, async ({ page }) => {
      await gotoSide(page, side);
      await openTwoLevelWithA1Focused(page);
      await moveTo(page, 'ParentA', 20);
      await page.keyboard.press('ArrowLeft');
      await page.waitForTimeout(80);
      await expectState(page, 'ParentA', 'ParentA', 1);
      await expectActions(page, []);
    });

    test(`ArrowDown stays in a keyboard-opened third layer during grace (${side})`, async ({ page }) => {
      await gotoSide(page, side);
      await openMenu(page, threeLevel);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(80);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(80);
      await expectState(page, 'AA1', 'AA1', 3);
      await moveTo(page, 'Sub1', 20);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(20);
      await expectState(page, 'AA2', 'AA2', 3);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectActions(page, ['AA2']);
      await expectState(page, null, null, 0);
    });

    test(`focus transfers after the 80ms grace control (${side})`, async ({ page }) => {
      await gotoSide(page, side);
      await openTwoLevelWithA1Focused(page);
      await moveTo(page, 'ParentA', 130);
      await expectState(page, 'ParentA', 'ParentA', 2);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(20);
      await expectState(page, 'ActB', 'ActB', 1);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectActions(page, ['ActB']);
      await expectState(page, null, null, 0);
    });
  }
});
