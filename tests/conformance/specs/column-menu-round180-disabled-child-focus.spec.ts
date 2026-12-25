import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Round180Api {
  setGridOption(key: string, value: unknown): void;
  showColumnMenu(id: string): void;
}

interface Round180Window extends Window {
  __api: Round180Api;
  __actions: string[];
}

interface ChildSeed {
  name: string;
  disabled?: boolean;
}

async function openHoveredSubmenu(page: Page, side: Side, children: ChildSeed[]): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 700 });
  await gotoSide(page, side);
  await page.evaluate((seeds) => {
    const host = window as unknown as Round180Window;
    host.__actions = [];
    host.__api.setGridOption('getColumnMenuItems', () => [
      {
        name: 'ParentA',
        subMenu: seeds.map(seed => ({
          name: seed.name,
          ...(seed.disabled ? { disabled: true } : {}),
          action: () => host.__actions.push(seed.name),
        })),
      },
      { name: 'BottomAct', action: () => host.__actions.push('BottomAct') },
    ]);
    host.__api.showColumnMenu('name');
  }, children);
  await page.waitForTimeout(200);
  const parent = item(page, 'ParentA');
  const box = await parent.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.waitForTimeout(400);
  await expect(menus(page)).toHaveCount(2);
}

function item(page: Page, name: string) {
  return page.locator('[role="menuitem"], [role="menuitemradio"]').filter({ hasText: name }).first();
}

function menus(page: Page) {
  return page.locator('.og-column-menu, .ag-menu');
}

async function clickItem(page: Page, name: string): Promise<void> {
  const box = await item(page, name).boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.waitForTimeout(100);
}

async function hoverItem(page: Page, name: string): Promise<void> {
  const box = await item(page, name).boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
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
  expect(await page.evaluate(() => (window as unknown as Round180Window).__actions)).toEqual(actions);
}

const leadingDisabled: ChildSeed[] = [
  { name: 'DisA1', disabled: true },
  { name: 'A2' },
  { name: 'A3' },
];
const middleDisabled: ChildSeed[] = [
  { name: 'A1' },
  { name: 'DisA2', disabled: true },
  { name: 'A3' },
];

test.describe('M7 round-180 disabled-child focus initialization', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`ArrowDown from a clicked leading disabled child activates A3 (${side})`, async ({ page }) => {
      await openHoveredSubmenu(page, side, leadingDisabled);
      await clickItem(page, 'DisA1');
      expect(await activeText(page)).toBe('A2');
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(80);
      expect(await activeText(page)).toBe('A3');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectActions(page, ['A3']);
    });

    test(`ArrowUp from a clicked middle disabled child wraps to A3 (${side})`, async ({ page }) => {
      await openHoveredSubmenu(page, side, middleDisabled);
      await clickItem(page, 'DisA2');
      expect(await activeText(page)).toBe('A1');
      await page.keyboard.press('ArrowUp');
      await page.waitForTimeout(80);
      expect(await activeText(page)).toBe('A3');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectActions(page, ['A3']);
    });

    test(`ArrowDown then ArrowUp returns to A2 before Enter (${side})`, async ({ page }) => {
      await openHoveredSubmenu(page, side, leadingDisabled);
      await clickItem(page, 'DisA1');
      expect(await activeText(page)).toBe('A2');
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(80);
      await page.keyboard.press('ArrowUp');
      await page.waitForTimeout(80);
      expect(await activeText(page)).toBe('A2');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      await expectActions(page, ['A2']);
    });

    test(`hovering a disabled child without clicking leaves ParentA focused (${side})`, async ({ page }) => {
      await openHoveredSubmenu(page, side, leadingDisabled);
      await hoverItem(page, 'DisA1');
      expect(await activeText(page)).toBe('ParentA');
      await expect(menus(page)).toHaveCount(2);
      await expectActions(page, []);
    });
  }
});
