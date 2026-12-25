import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface ActionWindow extends Window {
  __api: {
    updateGridOptions(options: Record<string, unknown>): void;
    showColumnMenu(id: string): void;
    getColumnState(): Array<{ colId: string; sort?: string | null }>;
  };
  __actions: string[];
  __btnClicks: number;
}

interface Scenario {
  name: string;
  open: 'api' | 'button' | 'contextmenu';
  keys: string[];
  option?: string;
  after?: 'typeHello' | 'typeAbc' | 'enter';
  expected: {
    active: string;
    input?: string;
    clicks?: number;
    sort?: string | null;
    actions: string[];
  };
}

const scenarios: Scenario[] = [
  {
    name: 'Enter action preserving input focus', open: 'api', keys: ['Enter'], after: 'typeHello',
    expected: { active: 'EXT_INPUT', input: 'hello', actions: ['FocusInput'] },
  },
  {
    name: 'pointer action preserving button focus', open: 'button', keys: [], option: 'FocusBtn', after: 'enter',
    expected: { active: 'EXT_BTN', clicks: 1, sort: null, actions: ['FocusBtn'] },
  },
  {
    name: 'contextmenu Space action preserving input focus', open: 'contextmenu', keys: ['Space'], after: 'typeAbc',
    expected: { active: 'EXT_INPUT', input: 'abc', actions: ['FocusInput'] },
  },
  {
    name: 'submenu pointer action preserving button focus', open: 'api',
    keys: ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowRight'],
    option: 'SubFocusBtn', after: 'enter',
    expected: { active: 'EXT_BTN', clicks: 1, sort: null, actions: ['SubFocusBtn'] },
  },
  {
    name: 'action moving focus to another header', open: 'api', keys: ['ArrowDown', 'ArrowDown', 'Enter'],
    expected: { active: 'HDR:c1', actions: ['FocusC1Header'] },
  },
  {
    name: 'blur-only action restores launching header', open: 'api',
    keys: ['ArrowDown', 'ArrowDown', 'ArrowDown', 'Enter'],
    expected: { active: 'HDR:c0', actions: ['BlurOnly'] },
  },
  {
    name: 'ordinary action restores launching header', open: 'api',
    keys: ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'Enter'],
    expected: { active: 'HDR:c0', actions: ['NormalAct'] },
  },
];

async function setup(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 700 });
  await page.evaluate(() => {
    const host = window as unknown as ActionWindow;
    host.__actions = [];
    host.__btnClicks = 0;
    const input = document.createElement('input');
    input.id = 'ext-input';
    const button = document.createElement('button');
    button.id = 'ext-btn';
    button.textContent = 'ExtBtn';
    button.addEventListener('click', () => { host.__btnClicks += 1; });
    document.body.append(input, button);
    const focus = (id: string) => document.getElementById(id)?.focus();
    host.__api.updateGridOptions({
      columnDefs: [
        { colId: 'c0', field: 'c0', headerName: 'C0', width: 120, sortable: true },
        { colId: 'c1', field: 'c1', headerName: 'C1', width: 120, sortable: true },
      ],
      rowData: [{ id: 'r0', c0: 1, c1: 2 }],
      getColumnMenuItems: () => [
        { name: 'FocusInput', action: () => { host.__actions.push('FocusInput'); focus('ext-input'); } },
        { name: 'FocusBtn', action: () => { host.__actions.push('FocusBtn'); focus('ext-btn'); } },
        {
          name: 'FocusC1Header',
          action: () => {
            host.__actions.push('FocusC1Header');
            document.querySelector<HTMLElement>('[col-id="c1"][role="columnheader"], [data-og-col-id="c1"][role="columnheader"]')?.focus();
          },
        },
        { name: 'BlurOnly', action: () => { host.__actions.push('BlurOnly'); (document.activeElement as HTMLElement | null)?.blur(); } },
        { name: 'NormalAct', action: () => { host.__actions.push('NormalAct'); } },
        {
          name: 'SubMenu',
          subMenu: [
            { name: 'SubFocusInput', action: () => { host.__actions.push('SubFocusInput'); focus('ext-input'); } },
            { name: 'SubFocusBtn', action: () => { host.__actions.push('SubFocusBtn'); focus('ext-btn'); } },
          ],
        },
      ],
    });
  });
  await page.waitForTimeout(120);
}

async function headerPoint(page: Page) {
  const point = await page.evaluate(() => {
    const header = document.querySelector<HTMLElement>('[col-id="c0"][role="columnheader"], [data-og-col-id="c0"][role="columnheader"]');
    const target = header?.querySelector<HTMLElement>('.ag-header-cell-menu-button, .og-header-menu-button') ?? header;
    const rect = target!.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  });
  expect(point).not.toBeNull();
  return point!;
}

async function open(page: Page, kind: Scenario['open']): Promise<void> {
  if (kind === 'api') {
    await page.evaluate(() => (window as unknown as ActionWindow).__api.showColumnMenu('c0'));
  } else {
    const point = await headerPoint(page);
    await page.mouse.click(point.x, point.y, kind === 'contextmenu' ? { button: 'right' } : {});
  }
  await page.waitForTimeout(100);
}

async function clickOption(page: Page, label: string): Promise<void> {
  const point = await page.evaluate((name) => {
    const option = [...document.querySelectorAll<HTMLElement>('.ag-menu-option, .og-menu-option')]
      .find(node => node.textContent?.trim() === name);
    if (!option) return null;
    const rect = option.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, label);
  expect(point, `menu option ${label}`).not.toBeNull();
  await page.mouse.click(point!.x, point!.y);
  await page.waitForTimeout(100);
}

async function snap(page: Page) {
  return page.evaluate(() => {
    const host = window as unknown as ActionWindow;
    const active = document.activeElement as HTMLElement | null;
    const header = active?.getAttribute('role') === 'columnheader'
      ? active
      : active?.closest<HTMLElement>('[role="columnheader"]');
    const activeName = active === document.body || active === null ? 'BODY'
      : active.id === 'ext-input' ? 'EXT_INPUT'
        : active.id === 'ext-btn' ? 'EXT_BTN'
          : header ? `HDR:${header.getAttribute('col-id') || header.getAttribute('data-og-col-id')}`
            : active?.tagName || 'NONE';
    return {
      menus: document.querySelectorAll('.ag-menu-list, .og-column-menu').length,
      active: activeName,
      input: (document.getElementById('ext-input') as HTMLInputElement | null)?.value ?? '',
      clicks: host.__btnClicks,
      sort: host.__api.getColumnState().find(column => column.colId === 'c0')?.sort ?? null,
      actions: [...host.__actions],
    };
  });
}

test.describe('M7 round-193 menu action focus ownership', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const scenario of scenarios) {
      test(`${scenario.name} (${side})`, async ({ page }) => {
        await gotoSide(page, side);
        await setup(page);
        await open(page, scenario.open);
        for (const key of scenario.keys) await page.keyboard.press(key);
        if (scenario.option) {
          await page.waitForTimeout(80);
          await clickOption(page, scenario.option);
        }
        await page.waitForTimeout(80);
        if (scenario.after === 'typeHello') await page.keyboard.type('hello');
        if (scenario.after === 'typeAbc') await page.keyboard.type('abc');
        if (scenario.after === 'enter') await page.keyboard.press('Enter');
        await page.waitForTimeout(60);
        const state = await snap(page);
        expect(state.menus).toBe(0);
        expect(state.active).toBe(scenario.expected.active);
        expect(state.actions).toEqual(scenario.expected.actions);
        if (scenario.expected.input !== undefined) expect(state.input).toBe(scenario.expected.input);
        if (scenario.expected.clicks !== undefined) expect(state.clicks).toBe(scenario.expected.clicks);
        if (scenario.expected.sort !== undefined) expect(state.sort).toBe(scenario.expected.sort);
      });
    }

    test(`own menu-button toggle restores header (${side})`, async ({ page }) => {
      await gotoSide(page, side);
      await setup(page);
      const point = await headerPoint(page);
      await page.mouse.click(point.x, point.y);
      await page.waitForTimeout(100);
      await page.mouse.click(point.x, point.y);
      await page.waitForTimeout(100);
      const state = await snap(page);
      expect(state.menus).toBe(0);
      expect(state.active).toBe('HDR:c0');
      expect(state.actions).toEqual([]);
    });
  }
});
