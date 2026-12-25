import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { setupRound105, type ColumnDef } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

type OpenKind = 'api' | 'button' | 'submenu';
type RemoveKind = 'setGridOption' | 'updateGridOptions';

interface MenuEvent { visible?: boolean; column?: { getColId(): string } }
interface TestApi {
  showColumnMenu(id: string): void;
  setGridOption(key: 'columnDefs', value: ColumnDef[]): void;
  updateGridOptions(options: { columnDefs: ColumnDef[] }): void;
  setColumnsVisible(ids: string[], visible: boolean): void;
  addEventListener(name: 'columnMenuVisibleChanged', listener: (event: MenuEvent) => void): void;
}
interface ProbeWindow extends Window {
  __api: TestApi;
  __r208Actions: string[];
  __r208Events: Array<{ visible: boolean | undefined; colId: string | null }>;
}

const remaining: ColumnDef = { colId: 'c1', field: 'c1', headerName: 'C1', width: 100 };

function emptyColumn(): ColumnDef {
  return {
    colId: '', field: 'c0', headerName: 'Empty', width: 120,
  };
}

async function readState(page: Page) {
  return page.evaluate(() => {
    const visibleMenus = [...document.querySelectorAll('.ag-menu-list, .og-column-menu')]
      .filter(element => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return rect.width > 0 && rect.height > 0
          && style.display !== 'none' && style.visibility !== 'hidden';
      });
    const active = document.activeElement;
    const item = active?.getAttribute('role')?.startsWith('menuitem')
      ? (active.querySelector('.ag-menu-option-text, .og-menu-option-text')?.textContent
        ?? active.textContent ?? '').trim()
      : null;
    return {
      menuLayers: visibleMenus.length,
      active: item ? `ITEM:${item}` : active === document.body ? 'BODY' : 'OTHER',
      actions: [...(window as unknown as ProbeWindow).__r208Actions],
      events: [...(window as unknown as ProbeWindow).__r208Events],
    };
  });
}

async function openMenu(page: Page, kind: OpenKind): Promise<void> {
  if (kind === 'button') {
    await page.locator('[role="columnheader"]').first()
      .locator('.ag-header-cell-menu-button, .og-header-menu-button').click();
  } else {
    await page.evaluate(() => (window as unknown as ProbeWindow).__api.showColumnMenu(''));
  }
  await page.waitForTimeout(160);
  if (kind === 'submenu') {
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(100);
  }
}

async function removeEmptyColumn(page: Page, kind: RemoveKind): Promise<void> {
  await page.evaluate(({ removeKind, defs }) => {
    const api = (window as unknown as ProbeWindow).__api;
    if (removeKind === 'setGridOption') api.setGridOption('columnDefs', defs);
    else api.updateGridOptions({ columnDefs: defs });
  }, { removeKind: kind, defs: [remaining] });
  await page.waitForTimeout(200);
}

async function prepare(page: Page, side: Side, withSubmenu = false): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 700 });
  await setupRound105(page, side, [emptyColumn(), remaining], [{ id: 'r0', c0: 1, c1: 2 }]);
  await page.evaluate(({ withSubmenu, other }) => {
    const w = window as unknown as ProbeWindow;
    const action = (name: string) => () => w.__r208Actions.push(name);
    w.__api.updateGridOptions({ columnDefs: [{
      colId: '', field: 'c0', headerName: 'Empty', width: 120,
      columnMenuItems: withSubmenu
        ? [{ name: 'Sub', subMenu: [{ name: 'SubAct', action: action('SubAct') }] }]
        : [{ name: 'StaleAct', action: action('StaleAct') }],
    }, other] });
  }, { withSubmenu, other: remaining });
  await page.waitForTimeout(160);
  await page.evaluate(() => {
    const w = window as unknown as ProbeWindow;
    w.__r208Actions = [];
    w.__r208Events = [];
    w.__api.addEventListener('columnMenuVisibleChanged', event => {
      w.__r208Events.push({ visible: event.visible, colId: event.column?.getColId() ?? null });
    });
  });
}

test.describe('M7 round-208 empty colId removal', () => {
  const cases: Array<{ name: string; open: OpenKind; remove: RemoveKind; submenu?: boolean }> = [
    { name: 'API open and setGridOption removal', open: 'api', remove: 'setGridOption' },
    { name: 'button open and updateGridOptions removal', open: 'button', remove: 'updateGridOptions' },
    { name: 'open submenu and setGridOption removal', open: 'submenu', remove: 'setGridOption', submenu: true },
  ];

  for (const item of cases) {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      test(`${item.name} (${side})`, async ({ page }) => {
        await prepare(page, side, item.submenu === true);
        await openMenu(page, item.open);
        await removeEmptyColumn(page, item.remove);
        expect(await readState(page)).toMatchObject({
          menuLayers: 0,
          active: 'BODY',
          actions: [],
          events: [
            { visible: true, colId: '' },
            { visible: false, colId: '' },
          ],
        });
        await page.keyboard.press('Enter');
        await page.waitForTimeout(80);
        expect(await readState(page)).toMatchObject({ menuLayers: 0, actions: [] });
      });
    }
  }

  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`hidden empty colId keeps its open menu until explicit close (${side})`, async ({ page }) => {
      await prepare(page, side);
      await openMenu(page, 'api');
      await page.evaluate(() => (window as unknown as ProbeWindow).__api.setColumnsVisible([''], false));
      await page.waitForTimeout(120);
      await removeEmptyColumn(page, 'setGridOption');
      expect(await readState(page)).toMatchObject({
        menuLayers: 1,
        events: [{ visible: true, colId: '' }],
      });
    });
  }
});
