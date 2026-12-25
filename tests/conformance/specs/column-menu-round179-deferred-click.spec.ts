import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Round179Api {
  setGridOption(key: string, value: unknown): void;
  showColumnMenu(id: string): void;
}

interface Round179Window extends Window {
  __api: Round179Api;
  __actions: string[];
}

interface MenuSeed {
  name: string;
  disabled?: boolean;
  sticky?: boolean;
  children?: string[];
}

const stickyItems: MenuSeed[] = [
  { name: 'ParentA', children: ['A1', 'A2'] },
  { name: 'StickyAct', sticky: true },
  { name: 'BottomAct' },
];
const disabledSubItems: MenuSeed[] = [
  { name: 'DisabledTop', disabled: true },
  { name: 'ParentA', children: ['A1', 'A2'] },
  { name: 'BottomAct' },
];
const disabledSimpleItems: MenuSeed[] = [
  { name: 'DisabledTop', disabled: true },
  { name: 'TopAct' },
  { name: 'BottomAct' },
];
const twoParentsItems: MenuSeed[] = [
  { name: 'ParentA', children: ['A1', 'A2'] },
  { name: 'ParentB', children: ['B1', 'B2'] },
];

async function openMenu(page: Page, side: Side, kind: 'sticky' | 'disabledSub' | 'disabledSimple' | 'twoParents'): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 700 });
  await gotoSide(page, side);
  await page.evaluate((seeds) => {
    const host = window as unknown as Round179Window;
    host.__actions = [];
    const build = (seed: MenuSeed): unknown => {
      if (seed.children) return { name: seed.name, subMenu: seed.children.map(name => ({ name, action: () => host.__actions.push(name) })) };
      return {
        name: seed.name,
        disabled: seed.disabled,
        ...(seed.sticky ? { suppressCloseOnSelect: true } : {}),
        action: () => host.__actions.push(seed.name),
      };
    };
    host.__api.setGridOption('getColumnMenuItems', () => seeds.map(build));
    host.__api.showColumnMenu('name');
  }, kind === 'sticky' ? stickyItems : kind === 'disabledSub' ? disabledSubItems : kind === 'disabledSimple' ? disabledSimpleItems : twoParentsItems);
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

async function openParent(page: Page, childFocused = false): Promise<void> {
  await moveTo(page, 'ParentA');
  await page.waitForTimeout(400);
  if (childFocused) {
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(80);
  }
}

async function clickDuringGrace(page: Page, name: string): Promise<void> {
  const point = await center(page, name);
  await page.mouse.move(point.x, point.y);
  await page.waitForTimeout(30);
  await page.mouse.click(point.x, point.y);
}

async function activeText(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const active = document.activeElement;
    if (!active?.getAttribute('role')?.startsWith('menuitem')) return null;
    return active.textContent?.replace(/[▶▸▾✕]/g, '').trim() ?? null;
  });
}

async function visualText(page: Page): Promise<string | null> {
  return page.evaluate(() => document.querySelector('.og-menu-option-focus, .ag-menu-option-active')?.textContent?.replace(/[▶▸▾✕]/g, '').trim() ?? null);
}

async function expectActions(page: Page, actions: string[]): Promise<void> {
  expect(await page.evaluate(() => (window as unknown as Round179Window).__actions)).toEqual(actions);
}

test.describe('M7 round-179 deferred click focus ownership', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const childFocused of [false, true]) {
      test(`clicking StickyAct during grace keeps DOM and visual focus on it, childFocused=${childFocused} (${side})`, async ({ page }) => {
        await openMenu(page, side, 'sticky');
        await openParent(page, childFocused);
        await clickDuringGrace(page, 'StickyAct');
        await page.waitForTimeout(150);
        await expect(menus(page)).toHaveCount(1);
        expect(await activeText(page)).toBe('StickyAct');
        expect(await visualText(page)).toBe('StickyAct');
        await expectActions(page, ['StickyAct']);
      });
    }

    test(`ArrowDown disarms stale A1 after a deferred StickyAct click (${side})`, async ({ page }) => {
      await openMenu(page, side, 'sticky');
      await openParent(page);
      const stale = await center(page, 'A1');
      await clickDuringGrace(page, 'StickyAct');
      await page.waitForTimeout(15);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(150);
      await expect(menus(page)).toHaveCount(1);
      expect(await activeText(page)).toBe('StickyAct');
      await page.mouse.click(stale.x, stale.y);
      await page.waitForTimeout(100);
      await expectActions(page, ['StickyAct']);
    });

    test(`child-focused ArrowDown advances from StickyAct and Enter activates it once (${side})`, async ({ page }) => {
      await openMenu(page, side, 'sticky');
      await openParent(page, true);
      await clickDuringGrace(page, 'StickyAct');
      await page.waitForTimeout(15);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(150);
      expect(await activeText(page)).toBe('StickyAct');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectActions(page, ['StickyAct', 'StickyAct']);
    });

    test(`ArrowDown after a disabled click closes ParentA and activates BottomAct (${side})`, async ({ page }) => {
      await openMenu(page, side, 'disabledSub');
      await openParent(page);
      await clickDuringGrace(page, 'DisabledTop');
      await page.waitForTimeout(15);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(150);
      await expect(menus(page)).toHaveCount(1);
      expect(await activeText(page)).toBe('BottomAct');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectActions(page, ['BottomAct']);
    });

    test(`a clicked disabled item keeps prior visual focus and blocks Enter activation (${side})`, async ({ page }) => {
      await openMenu(page, side, 'disabledSimple');
      await clickDuringGrace(page, 'DisabledTop');
      await page.waitForTimeout(100);
      expect(await activeText(page)).toBe('DisabledTop');
      expect(await visualText(page)).toBe('TopAct');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expect(menus(page)).toHaveCount(1);
      await expectActions(page, []);
    });
    for (const childFocused of [false, true]) {
      test(`clicking ParentB during grace retains immediate keyboard opening, childFocused=${childFocused} (${side})`, async ({ page }) => {
        await openMenu(page, side, 'twoParents');
        await openParent(page, childFocused);
        await clickDuringGrace(page, 'ParentB');
        await page.waitForTimeout(150);
        expect(await activeText(page)).toBe('ParentB');
        await page.keyboard.press('ArrowRight');
        await page.waitForTimeout(80);
        await page.keyboard.press('Enter');
        await page.waitForTimeout(80);
        await expectActions(page, ['B1']);
      });
    }
  }
});
