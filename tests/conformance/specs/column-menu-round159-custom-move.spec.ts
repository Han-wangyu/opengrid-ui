import { expect, test, type Page } from '@playwright/test';
import { setupRound105 } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';
import { leaf } from './round153-driver';

interface MenuApi {
  updateGridOptions(options: Record<string, unknown>): void;
  showColumnMenu(id: string): void;
  applyColumnState(input: { applyOrder: boolean; state: Array<{ colId: string }> }): void;
  getColumnState(): Array<{ colId: string }>;
  moveColumnByIndex(from: unknown, target: unknown): void;
}
interface MenuWindow extends Window {
  __api: MenuApi;
  __actions: string[];
}
interface OptionObservation {
  text: string;
  role: string | null;
  checked: string | null;
  disabled: string | null;
}
interface MoveCase {
  name: string;
  from: unknown;
  target: unknown;
  expected: string[];
}

const rows = [{ id: 'r0', a: 'Alpha', b: 'Beta', c: 'Gamma', d: 'Delta' }];
const ids = ['a', 'b', 'c', 'd'];
const moveCases: MoveCase[] = [
  { name: 'str2', from: '2', target: 1, expected: ['a', 'c', 'b', 'd'] },
  { name: 'str0', from: '0', target: 2, expected: ['b', 'c', 'a', 'd'] },
  { name: 'leadingZero', from: '01', target: 2, expected: ids },
  { name: 'floatString', from: '1.0', target: 2, expected: ids },
  { name: 'spaced', from: ' 1 ', target: 2, expected: ids },
  { name: 'true', from: true, target: 3, expected: ids },
  { name: 'null', from: null, target: 2, expected: ids },
  { name: 'float', from: 1.5, target: 0, expected: ids },
];

async function setupMenu(page: Page, side: Side, items: unknown[]) {
  await page.setViewportSize({ width: 1400, height: 700 });
  await setupRound105(page, side, ids.map(id => leaf(id)), rows);
  await page.evaluate(rawItems => {
    const w = window as unknown as MenuWindow;
    w.__actions = [];
    const decorate = (list: unknown[]): unknown[] => list.map(value => {
      if (!value || typeof value !== 'object') return value;
      const item = value as { log?: string; subMenu?: unknown[] };
      return {
        ...item,
        ...(item.log ? { action: () => w.__actions.push(item.log!) } : {}),
        ...(item.subMenu ? { subMenu: decorate(item.subMenu) } : {}),
      };
    });
    w.__api.updateGridOptions({
      columnDefs: ['a', 'b', 'c', 'd'].map(colId => ({
        colId,
        field: colId,
        width: 140,
        ...(colId === 'a' ? { columnMenuItems: decorate(rawItems) } : {}),
      })),
    });
  }, items);
  await page.waitForTimeout(160);
  await page.evaluate(() => (window as unknown as MenuWindow).__api.showColumnMenu('a'));
  await page.waitForTimeout(220);
}

async function visibleOptions(page: Page): Promise<OptionObservation[]> {
  return page.evaluate(() => [...document.querySelectorAll(
    '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]',
  )].filter(element => element.getClientRects().length).map(element => ({
    text: element.querySelector('.ag-menu-option-text, .og-menu-option-text')?.textContent
      ?? element.textContent ?? '',
    role: element.getAttribute('role'),
    checked: element.getAttribute('aria-checked'),
    disabled: element.getAttribute('aria-disabled'),
  })));
}

test.describe('M7 round-159 custom menu and move edges', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`survives nullish root and nested custom items (${side})`, async ({ page }) => {
      await setupMenu(page, side, [
        null,
        undefined,
        { name: 'AfterNull' },
        { name: 'Parent', subMenu: [null, { name: 'Child' }] },
      ]);
      expect((await visibleOptions(page)).map(item => item.text)).toEqual([
        '', '', 'AfterNull', 'Parent',
      ]);
      await page.getByText('Parent', { exact: true }).first().hover();
      await page.waitForTimeout(450);
      const all = await visibleOptions(page);
      expect(all.slice(4).map(item => item.text)).toEqual(['', 'Child']);
    });

    test(`preserves raw checked values and truthy action flags (${side})`, async ({ page }) => {
      await setupMenu(page, side, [
        { name: 'One', checked: 1 },
        { name: 'Zero', checked: 0 },
        { name: 'False', checked: false },
        { name: 'Null', checked: null },
        { name: 'Yes', checked: 'yes' },
        { name: 'DisNum', disabled: 1, log: 'disabled' },
        { name: 'SuppNum', suppressCloseOnSelect: 1, log: 'supp_num' },
      ]);
      const options = await visibleOptions(page);
      expect(options.map(item => ({
        text: item.text, role: item.role, checked: item.checked,
      }))).toEqual([
        { text: 'One', role: 'menuitemcheckbox', checked: '1' },
        { text: 'Zero', role: 'menuitemcheckbox', checked: '0' },
        { text: 'False', role: 'menuitemcheckbox', checked: 'false' },
        { text: 'Null', role: 'menuitem', checked: null },
        { text: 'Yes', role: 'menuitemcheckbox', checked: 'yes' },
        { text: 'DisNum', role: 'menuitem', checked: null },
        { text: 'SuppNum', role: 'menuitem', checked: null },
      ]);
      expect(options[5]!.disabled).toBe('true');
      await page.getByText('DisNum', { exact: true }).first().click();
      await page.waitForTimeout(160);
      expect(await visibleOptions(page)).toHaveLength(7);
      await page.getByText('SuppNum', { exact: true }).first().click();
      await page.waitForTimeout(180);
      expect(await visibleOptions(page)).toHaveLength(7);
      expect(await page.evaluate(() => (window as unknown as MenuWindow).__actions)).toEqual(['supp_num']);
    });

    test(`uses raw source property keys for moveColumnByIndex (${side})`, async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 700 });
      await setupRound105(page, side, ids.map(id => leaf(id)), rows);
      const results = await page.evaluate(async cases => {
        const api = (window as unknown as MenuWindow).__api;
        const output: Array<{ name: string; order: string[] }> = [];
        for (const testCase of cases) {
          api.applyColumnState({
            applyOrder: true,
            state: ['a', 'b', 'c', 'd'].map(colId => ({ colId })),
          });
          api.moveColumnByIndex(testCase.from, testCase.target);
          await new Promise(resolve => setTimeout(resolve, 20));
          output.push({
            name: testCase.name,
            order: api.getColumnState().map(entry => entry.colId),
          });
        }
        return output;
      }, moveCases);
      expect(results.map(result => result.name)).toEqual(moveCases.map(item => item.name));
      results.forEach((result, index) => {
        expect(result.order, result.name).toEqual(moveCases[index]!.expected);
      });
    });

    test(`keeps empty-string column ids valid for index moves (${side})`, async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 700 });
      await setupRound105(page, side, [leaf('a'), leaf('b')], rows);
      const order = await page.evaluate(async () => {
        const api = (window as unknown as MenuWindow).__api;
        api.updateGridOptions({
          columnDefs: [
            { colId: '', field: 'a', width: 140 },
            { colId: 'b', field: 'b', width: 140 },
          ],
        });
        await new Promise(resolve => setTimeout(resolve, 220));
        api.applyColumnState({
          applyOrder: true,
          state: [{ colId: '' }, { colId: 'b' }],
        });
        api.moveColumnByIndex('0', 1);
        await new Promise(resolve => setTimeout(resolve, 30));
        return api.getColumnState().map(entry => entry.colId);
      });
      expect(order).toEqual(['b', '']);
    });

    test(`renders text icons and delayed tooltips (${side})`, async ({ page }) => {
      await setupMenu(page, side, [{ name: 'Icon Item', icon: 'tick', tooltip: 'Tip T' }]);
      const icon = await page.evaluate(() => ({
        text: document.querySelector('.ag-menu-option-icon, .og-menu-option-icon')?.textContent ?? null,
        title: document.querySelector('[role="menuitem"]')?.getAttribute('title') ?? null,
      }));
      expect(icon).toEqual({ text: 'tick', title: null });
      await page.getByText('Icon Item', { exact: true }).first().hover();
      await page.waitForTimeout(280);
      const early = await page.evaluate(() => {
        const referenceTip = document.querySelector('.ag-menu-tooltip');
        const option = document.querySelector('.og-menu-option[data-tooltip]');
        const pseudo = option ? getComputedStyle(option, '::after') : null;
        return {
          referenceVisible: Boolean(referenceTip?.getClientRects().length),
          ogVisibility: pseudo?.visibility ?? null,
        };
      });
      if (side === 'reference') expect(early.referenceVisible).toBe(false);
      else expect(early.ogVisibility).toBe('hidden');
      await page.waitForTimeout(2300);
      const late = await page.evaluate(() => {
        const referenceTip = [...document.querySelectorAll('.ag-menu-tooltip')]
          .find(element => element.getClientRects().length);
        const option = document.querySelector('.og-menu-option[data-tooltip]');
        const pseudo = option ? getComputedStyle(option, '::after') : null;
        return {
          referenceText: referenceTip?.textContent ?? null,
          content: pseudo?.content ?? null,
          visibility: pseudo?.visibility ?? null,
          opacity: pseudo?.opacity ?? null,
        };
      });
      if (side === 'reference') {
        expect(late.referenceText).toBe('Tip T');
      } else {
        expect(late.content).toContain('Tip T');
        expect(late.visibility).toBe('visible');
        expect(late.opacity).toBe('1');
      }
    });
  }
});
