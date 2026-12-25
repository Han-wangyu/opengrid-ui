import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Round186Api {
  setGridOption(key: string, value: unknown): void;
  showColumnMenu(id: string): void;
}

interface Round186Window extends Window {
  __api: Round186Api;
  __actions: string[];
}

type MenuSeed = string | {
  name: string;
  disabled?: boolean;
  children?: MenuSeed[];
};

async function openMenu(page: Page, side: Side, seeds: MenuSeed[]): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 700 });
  await gotoSide(page, side);
  await page.evaluate((items) => {
    const host = window as unknown as Round186Window;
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
  expect(await page.evaluate(() => (window as unknown as Round186Window).__actions)).toEqual(actions);
}

const disabledParent: MenuSeed[] = [
  { name: 'Dis1', disabled: true },
  { name: 'DisSub', disabled: true, children: [{ name: 'A1' }, { name: 'A2' }] },
];

test.describe('M7 round-186 disabled navigation and single-option no-op arrows', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`ArrowUp reaches a disabled submenu from the uninitialized root (${side})`, async ({ page }) => {
      await openMenu(page, side, disabledParent);
      await expectState(page, 'Dis1', null, 1);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(80);
      await expectState(page, 'Dis1', null, 1);
      await page.keyboard.press('ArrowUp');
      await page.waitForTimeout(80);
      await expectState(page, 'DisSub', 'DisSub', 1);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(100);
      await expectState(page, 'A1', 'A1', 2);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectState(page, null, null, 0);
      await expectActions(page, ['A1']);
    });

    test(`two ArrowDown commands reach a disabled submenu (${side})`, async ({ page }) => {
      await openMenu(page, side, disabledParent);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(80);
      await expectState(page, 'Dis1', 'Dis1', 1);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(80);
      await expectState(page, 'DisSub', 'DisSub', 1);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(100);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectState(page, null, null, 0);
      await expectActions(page, ['A1']);
    });

    test(`ArrowDown navigates a click-focused all-disabled L1 layer (${side})`, async ({ page }) => {
      await openMenu(page, side, [{
        name: 'ParentA',
        children: [
          { name: 'Dis1', disabled: true },
          { name: 'DisSub', disabled: true, children: [{ name: 'AA1' }] },
        ],
      }]);
      await moveTo(page, 'ParentA', 400);
      await expectState(page, 'ParentA', 'ParentA', 2);
      await moveTo(page, 'Dis1', 0);
      await page.mouse.down();
      await page.mouse.up();
      await page.waitForTimeout(80);
      await expectState(page, 'Dis1', null, 2);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(80);
      await expectState(page, 'Dis1', 'Dis1', 2);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(80);
      await expectState(page, 'DisSub', 'DisSub', 2);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(100);
      await expectState(page, 'AA1', 'AA1', 3);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectState(page, null, null, 0);
      await expectActions(page, ['AA1']);
    });

    test(`single-option root and L1 arrows preserve open children (${side})`, async ({ page }) => {
      await openMenu(page, side, [{
        name: 'ParentA',
        children: [{ name: 'OnlySub', children: [{ name: 'A1' }] }],
      }]);
      await moveTo(page, 'ParentA', 400);
      await expectState(page, 'ParentA', 'ParentA', 2);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowUp');
      await page.waitForTimeout(100);
      await expectState(page, 'ParentA', 'ParentA', 2);
      await moveTo(page, 'OnlySub', 400);
      await expectState(page, 'OnlySub', 'OnlySub', 3);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(100);
      await expectState(page, 'OnlySub', 'OnlySub', 3);
      await item(page, 'A1').click();
      await page.waitForTimeout(100);
      await expectState(page, null, null, 0);
      await expectActions(page, ['A1']);
    });

    test(`ArrowDown does not cancel a pending single-option hover open (${side})`, async ({ page }) => {
      await openMenu(page, side, [{ name: 'ParentA', children: [{ name: 'A1' }] }]);
      await moveTo(page, 'ParentA', 100);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(380);
      await expectState(page, 'ParentA', 'ParentA', 2);
      await item(page, 'A1').click();
      await page.waitForTimeout(100);
      await expectActions(page, ['A1']);
    });

    test(`ArrowDown to another option still closes the current child (${side})`, async ({ page }) => {
      await openMenu(page, side, [
        { name: 'ParentA', children: [{ name: 'A1' }] },
        { name: 'Dis1', disabled: true },
      ]);
      await moveTo(page, 'ParentA', 400);
      await expectState(page, 'ParentA', 'ParentA', 2);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(100);
      await expectState(page, 'Dis1', 'Dis1', 1);
      await expectActions(page, []);
    });
  }
});
