import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Round201Api {
  showColumnMenu(id: string): void;
  hidePopupMenu(): void;
  updateGridOptions(options: Record<string, unknown>): void;
  setGridOption(key: string, value: unknown): void;
}

interface Round201Window extends Window {
  __api: Round201Api;
  __r201Actions: string[];
}

type Mode = 'grid' | 'inherit' | 'legacy' | 'main' | 'defaults' | 'runtime' | 'returnNull' | 'empty';

async function prepare(page: Page, side: Side, mode: Mode): Promise<void> {
  await gotoSide(page, side);
  await page.evaluate(kind => {
    const w = window as unknown as Round201Window;
    const action = (name: string) => ({
      name,
      action: () => w.__r201Actions.push(name),
    });
    w.__r201Actions = [];
    const defs = ['c0', 'c1'].map(colId => ({
      colId, field: colId, headerName: colId.toUpperCase(), width: 120,
    })) as Array<Record<string, unknown>>;
    const options: Record<string, unknown> = {
      columnDefs: defs,
      columnMenuItems: undefined,
      mainMenuItems: undefined,
      getColumnMenuItems: undefined,
      getMainMenuItems: undefined,
    };
    if (kind === 'grid') {
      defs[0]!.columnMenuItems = null;
      options.getColumnMenuItems = () => [action('GridAct')];
    } else if (kind === 'inherit') {
      defs[0]!.columnMenuItems = null;
      options.defaultColDef = { columnMenuItems: [action('DefaultAct')] };
    } else if (kind === 'legacy') {
      defs[0]!.columnMenuItems = null;
      defs[0]!.mainMenuItems = [action('LegacyAct')];
    } else if (kind === 'main') {
      defs[0]!.mainMenuItems = [action('LegacyAct')];
      defs[1]!.mainMenuItems = null;
      options.getColumnMenuItems = null;
      options.getMainMenuItems = () => [action('MainCbAct')];
    } else if (kind === 'defaults') {
      options.getColumnMenuItems = null;
      options.getMainMenuItems = null;
    } else if (kind === 'runtime') {
      options.getColumnMenuItems = () => [action('GridAct')];
    } else if (kind === 'returnNull') {
      defs[0]!.columnMenuItems = () => null;
      options.getColumnMenuItems = () => [action('GridAct')];
    } else if (kind === 'empty') {
      defs[0]!.columnMenuItems = [];
      options.getColumnMenuItems = () => [action('GridAct')];
    }
    w.__api.updateGridOptions(options);
    if (kind === 'runtime') w.__api.setGridOption('getColumnMenuItems', null);
  }, mode);
  await page.waitForTimeout(160);
}

async function show(page: Page, colId = 'c0'): Promise<void> {
  await page.evaluate(id => {
    (window as unknown as Round201Window).__api.showColumnMenu(id);
  }, colId);
  await page.waitForTimeout(140);
}

async function hide(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as Round201Window).__api.hidePopupMenu();
  });
  await page.waitForTimeout(100);
}

async function snap(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as Round201Window;
    return {
      menus: document.querySelectorAll('.ag-menu, .og-column-menu').length,
      items: [...document.querySelectorAll('[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]')]
        .map(element => (element.textContent ?? '').replace(/[▶►▸]/g, '').trim()),
      actions: [...w.__r201Actions],
    };
  });
}

test('R201 null columnMenuItems falls through to the grid provider and preserves activation', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await prepare(page, side, 'grid');
    await show(page);
    expect(await snap(page), side).toMatchObject({ menus: 1, items: ['GridAct'] });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(120);
    expect((await snap(page)).actions, side).toEqual(['GridAct']);
  }
});

test('R201 null columnMenuItems overrides inherited defaults without selecting null as custom items', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await prepare(page, side, 'inherit');
    await show(page);
    expect((await snap(page)).items[0], side).toBe('Sort Ascending');
    await hide(page);
    await show(page, 'c1');
    expect((await snap(page)).items, side).toEqual(['DefaultAct']);
  }
});

test('R201 null grid and column providers fall through to legacy providers', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await prepare(page, side, 'legacy');
    await show(page);
    expect((await snap(page)).items, `${side} column null`).toEqual(['LegacyAct']);

    await prepare(page, side, 'main');
    await show(page);
    expect((await snap(page)).items, `${side} legacy column`).toEqual(['LegacyAct']);
    await hide(page);
    await show(page, 'c1');
    expect((await snap(page)).items, `${side} legacy null`).toEqual(['MainCbAct']);
  }
});

test('R201 null getMainMenuItems and runtime-cleared getColumnMenuItems restore defaults', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await prepare(page, side, 'defaults');
    await show(page);
    const defaults = await snap(page);
    expect(defaults.menus, `${side} main null`).toBe(1);
    expect(defaults.items[0], `${side} main null`).toBe('Sort Ascending');

    await prepare(page, side, 'runtime');
    await show(page);
    const runtime = await snap(page);
    expect(runtime.menus, `${side} runtime null`).toBe(1);
    expect(runtime.items[0], `${side} runtime null`).toBe('Sort Ascending');
  }
});

test('R201 null provider results and explicit empty arrays still suppress the menu', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const mode of ['returnNull', 'empty'] as Mode[]) {
      await prepare(page, side, mode);
      await show(page);
      expect(await snap(page), `${side} ${mode}`).toMatchObject({ menus: 0, items: [] });
    }
  }
});
