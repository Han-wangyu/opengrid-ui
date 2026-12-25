import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Round192Api {
  updateGridOptions(options: Record<string, unknown>): void;
  showColumnMenu(id: string): void;
}

interface Round192Window extends Window {
  __api: Round192Api;
  __actions: string[];
}

interface MenuSeed {
  name: string;
  subMenu?: MenuSeed[];
}

function leaf(name: string): MenuSeed {
  return { name };
}

function branch(name: string, ...children: MenuSeed[]): MenuSeed {
  return { name, subMenu: children };
}

function menuItems(depth: number): MenuSeed[] {
  const l1 = depth === 3
    ? branch('L1P', leaf('L2A'), leaf('L2B'))
    : branch('L1P', branch('L2P', leaf('L3A'), leaf('L3B')), leaf('L2Act'));
  return [branch('L0P', l1, leaf('L1Act')), leaf('L0Act')];
}

async function setup(page: Page, side: Side, depth: number): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 700 });
  await gotoSide(page, side);
  await page.evaluate(({ items }) => {
    const host = window as unknown as Round192Window;
    host.__actions = [];
    const build = (seed: MenuSeed): Record<string, unknown> => ({
      name: seed.name,
      ...(seed.subMenu
        ? { subMenu: seed.subMenu.map(build) }
        : { action: () => host.__actions.push(seed.name) }),
    });
    host.__api.updateGridOptions({
      columnDefs: [
        { colId: 'c0', field: 'c0', headerName: 'C0', width: 120 },
        { colId: 'c1', field: 'c1', headerName: 'C1', width: 120 },
      ],
      rowData: [{ id: 'r0', c0: 1, c1: 2 }],
      getColumnMenuItems: () => items.map(build),
    });
  }, { items: menuItems(depth) });
  await page.waitForTimeout(120);
}

async function hover(page: Page, name: string, settle: number): Promise<void> {
  const point = await page.evaluate((label) => {
    const item = [...document.querySelectorAll('[role="menuitem"]')]
      .find(node => (node.textContent || '').replace(/[▶▸▾✕]/g, '').trim() === label);
    if (!item) return null;
    const rect = item.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, name);
  expect(point, `menu item ${name}`).not.toBeNull();
  const hit = await page.evaluate(({ x, y, label }) => document.elementFromPoint(x, y)
    ?.closest('[role^="menuitem"]')?.textContent?.includes(label) ?? false, { ...point!, label: name });
  expect(hit, `uncovered pointer target for ${name}`).toBe(true);
  await page.mouse.move(point!.x, point!.y);
  await page.waitForTimeout(settle);
}

async function snap(page: Page) {
  return page.evaluate(() => {
    const active = document.activeElement;
    return {
      focus: active?.matches('[role^="menuitem"]')
        ? (active.textContent || '').replace(/[▶▸▾✕]/g, '').trim()
        : null,
      menus: document.querySelectorAll('.ag-menu, .og-column-menu').length,
      actions: [...(window as unknown as Round192Window).__actions],
    };
  });
}

interface Scenario {
  name: string;
  depth: number;
  target: string;
  settle: number;
  beforeFocus: string;
  openByHover?: boolean;
  activate?: 'Enter';
  expectedActions: string[];
  expectedFocus?: string | null;
  expectedMenus?: number;
}

const scenarios: Scenario[] = [
  { name: 'three-level L0 transfer after 130ms', depth: 3, target: 'L0P', settle: 130, beforeFocus: 'L0P', expectedActions: ['L0Act'] },
  { name: 'three-level L0 collapse then Enter', depth: 3, target: 'L0P', settle: 380, beforeFocus: 'L0P', activate: 'Enter', expectedActions: [], expectedFocus: 'L1P', expectedMenus: 2 },
  { name: 'hover-opened three-level L0 transfer', depth: 3, target: 'L0P', settle: 380, beforeFocus: 'L0P', openByHover: true, expectedActions: ['L0Act'] },
  { name: 'four-level L1 transfer and collapse', depth: 4, target: 'L1P', settle: 380, beforeFocus: 'L1P', expectedActions: ['L1Act'] },
  { name: 'four-level L0 transfer and collapse', depth: 4, target: 'L0P', settle: 380, beforeFocus: 'L0P', expectedActions: ['L0Act'] },
  { name: '20ms grace retains deepest keyboard focus', depth: 3, target: 'L0P', settle: 20, beforeFocus: 'L2A', expectedActions: ['L2B'] },
];

test.describe('M7 round-192 uncovered ancestor hover ownership', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const scenario of scenarios) {
      test(`${scenario.name} (${side})`, async ({ page }) => {
        await setup(page, side, scenario.depth);
        await page.evaluate(() => (window as unknown as Round192Window).__api.showColumnMenu('c0'));
        await page.waitForTimeout(100);
        if (scenario.openByHover) {
          await hover(page, 'L0P', 360);
          await hover(page, 'L1P', 360);
          await hover(page, 'L2A', 80);
        } else {
          for (let i = 1; i < scenario.depth; i += 1) {
            await page.keyboard.press('ArrowRight');
            await page.waitForTimeout(60);
          }
        }
        await hover(page, scenario.target, scenario.settle);
        expect((await snap(page)).focus).toBe(scenario.beforeFocus);
        if (scenario.activate === 'Enter') {
          await page.keyboard.press('Enter');
          await page.waitForTimeout(100);
        } else {
          await page.keyboard.press('ArrowDown');
          await page.waitForTimeout(50);
          await page.keyboard.press('Enter');
          await page.waitForTimeout(100);
        }
        const end = await snap(page);
        expect(end.actions).toEqual(scenario.expectedActions);
        if (scenario.expectedFocus !== undefined) expect(end.focus).toBe(scenario.expectedFocus);
        if (scenario.expectedMenus !== undefined) expect(end.menus).toBe(scenario.expectedMenus);
      });
    }
  }
});
