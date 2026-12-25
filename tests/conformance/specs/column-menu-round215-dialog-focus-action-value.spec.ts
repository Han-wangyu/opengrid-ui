import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { setupRound105, type ColumnDef } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

interface ActionObservation {
  source: string;
  hasValue: boolean;
  valueIsNull: boolean;
  valueIsUndefined: boolean;
  nodeIsNull: boolean;
  columnGroupIsNull: boolean;
  colId: string | null;
}

interface TestApi {
  showColumnChooser(): void;
  showColumnMenu(id: string): void;
  updateGridOptions(options: { columnDefs: ColumnDef[] }): void;
}

interface ProbeWindow extends Window {
  __api: TestApi;
  __r215Actions: ActionObservation[];
}

const defs: ColumnDef[] = [
  { colId: 'c0', field: 'c0', headerName: 'Alpha', width: 120 },
  { colId: 'c1', field: 'c1', headerName: 'Beta', width: 120 },
];

async function prepare(page: Page, side: Side, withActions = false): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 700 });
  await setupRound105(page, side, defs, [{ id: 'r0', c0: 1, c1: 2 }]);
  if (!withActions) return;
  await page.evaluate((other) => {
    const w = window as unknown as ProbeWindow;
    w.__r215Actions = [];
    const action = (source: string) => (params: {
      value: unknown;
      node: unknown;
      columnGroup: unknown;
      column: { getColId(): string };
    }) => {
      w.__r215Actions.push({
        source,
        hasValue: 'value' in params,
        valueIsNull: params.value === null,
        valueIsUndefined: params.value === undefined,
        nodeIsNull: params.node === null,
        columnGroupIsNull: params.columnGroup === null,
        colId: params.column.getColId(),
      });
    };
    w.__api.updateGridOptions({
      columnDefs: [{
        colId: 'c0', field: 'c0', headerName: 'Alpha', width: 120,
        columnMenuItems: [
          { name: 'RootAct', action: action('root') },
          { name: 'Parent', subMenu: [{ name: 'SubAct', action: action('submenu') }] },
        ],
      }, other],
    });
  }, defs[1]!);
  await page.waitForTimeout(160);
}

async function chooserState(page: Page) {
  return page.evaluate(() => {
    const dialogs = [...document.querySelectorAll('[role="dialog"]')].filter(element => {
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
    const dialog = dialogs[0];
    const active = document.activeElement;
    const header = active?.closest?.('[role="columnheader"]');
    const headerId = header?.getAttribute('col-id')
      ?? header?.getAttribute('data-og-col-id')
      ?? null;
    return {
      dialogCount: dialogs.length,
      tabIndex: dialog?.getAttribute('tabindex') ?? null,
      activeRole: active?.getAttribute('role') ?? null,
      inDialog: Boolean(active?.closest?.('[role="dialog"]')),
      headerId,
    };
  });
}

test.describe('M7 round-215 chooser empty-area focus and action value', () => {
  for (const search of ['', 'zzzz']) {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      test(`empty dialog body retains Escape dismissal, search=${search || 'none'} (${side})`, async ({ page }) => {
        await prepare(page, side);
        await page.locator('[role="columnheader"]').first().focus();
        await page.waitForTimeout(80);
        await page.evaluate(() => (window as unknown as ProbeWindow).__api.showColumnChooser());
        await page.waitForTimeout(150);
        if (search) {
          const input = page.locator('input[aria-label="Search columns"]');
          await input.click();
          await input.fill(search);
          await page.waitForTimeout(600);
        }
        const box = await page.locator('[role="dialog"]:visible').first().boundingBox();
        expect(box).not.toBeNull();
        await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height - 20);
        await page.waitForTimeout(100);
        expect(await chooserState(page)).toMatchObject({
          dialogCount: 1,
          tabIndex: '-1',
          activeRole: 'dialog',
          inDialog: true,
        });
        await page.keyboard.press('Escape');
        await page.waitForTimeout(120);
        expect(await chooserState(page)).toMatchObject({
          dialogCount: 0,
          headerId: 'c0',
        });
      });
    }
  }

  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`root and submenu actions receive null value (${side})`, async ({ page }) => {
      await prepare(page, side, true);
      await page.evaluate(() => (window as unknown as ProbeWindow).__api.showColumnMenu('c0'));
      await page.waitForTimeout(120);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(120);
      await page.evaluate(() => (window as unknown as ProbeWindow).__api.showColumnMenu('c0'));
      await page.waitForTimeout(120);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(100);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(140);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(120);
      const actions = await page.evaluate(() => (window as unknown as ProbeWindow).__r215Actions);
      expect(actions).toHaveLength(2);
      for (const action of actions) {
        expect(action).toMatchObject({
          hasValue: true,
          valueIsNull: true,
          valueIsUndefined: false,
          nodeIsNull: true,
          columnGroupIsNull: true,
          colId: 'c0',
        });
      }
      expect(actions.map(action => action.source)).toEqual(['root', 'submenu']);
    });
  }
});
