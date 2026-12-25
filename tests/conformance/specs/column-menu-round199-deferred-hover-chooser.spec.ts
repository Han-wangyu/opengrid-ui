import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Round199Api {
  showColumnMenu(id: string): void;
  showColumnChooser(): void;
  getColumnState(): Array<{ colId: string; hide?: boolean }>;
  updateGridOptions(options: Record<string, unknown>): void;
}

interface Round199Window extends Window {
  __api: Round199Api;
  __r199Actions?: string[];
}

async function prepare(page: Page, chooser = false): Promise<void> {
  await page.evaluate(isChooser => {
    const w = window as unknown as Round199Window;
    const actions: string[] = [];
    w.__r199Actions = actions;
    const action = (name: string) => () => actions.push(name);
    const menuColumns = [
      {
        colId: 'c0', field: 'c0', headerName: 'C0', width: 120,
        columnMenuItems: [
          {
            name: 'ParentA',
            subMenu: [
              {
                name: 'SubB',
                subMenu: [
                  { name: 'Leaf1', action: action('Leaf1') },
                  { name: 'Leaf2', action: action('Leaf2') },
                ],
              },
              { name: 'A2', action: action('A2') },
            ],
          },
          { name: 'ParentB', subMenu: [{ name: 'B1' }, { name: 'B2' }] },
          { name: 'ActC', action: action('ActC') },
        ],
      },
      { colId: 'c1', field: 'c1', headerName: 'C1', width: 120 },
    ];
    const chooserColumns = [
      {
        headerName: 'G1', groupId: 'g1',
        children: [
          { colId: 'c0', field: 'c0', headerName: 'C0', width: 100 },
          { colId: 'c1', field: 'c1', headerName: 'C1', width: 100 },
        ],
      },
      { colId: 'c2', field: 'c2', headerName: 'C2', width: 100 },
    ];
    w.__api.updateGridOptions({
      columnDefs: isChooser ? chooserColumns : menuColumns,
      rowData: [{ id: 'r0', c0: 2, c1: 10, c2: 20 }],
      getRowId: (params: { data: { id: string } }) => params.data.id,
    });
  }, chooser);
  await page.waitForTimeout(180);
}

async function openMenu(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as Round199Window).__api.showColumnMenu('c0');
  });
  await page.waitForTimeout(150);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(90);
}

async function hoverOption(page: Page, label: string): Promise<void> {
  const point = await page.evaluate(text => {
    const item = Array.from(document.querySelectorAll('[role^="menuitem"]')).find(element =>
      (element.textContent ?? '').replace(/[▶►▸]/g, '').trim() === text);
    if (!item) return null;
    const rect = item.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, label);
  expect(point, label).not.toBeNull();
  await page.mouse.move(point!.x, point!.y);
  await page.waitForTimeout(30);
}

async function menuSnap(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as Round199Window;
    const activeElement = document.activeElement;
    let active = 'BODY';
    if (activeElement && activeElement !== document.body) {
      const role = activeElement.getAttribute('role') || activeElement.tagName;
      const text = (activeElement.getAttribute('aria-label') || activeElement.textContent || '')
        .replace(/[▶►▸]/g, '').trim();
      active = `${role}:${text}`;
    }
    return {
      menus: document.querySelectorAll('.ag-menu, .og-column-menu').length,
      active,
      expanded: [...document.querySelectorAll('[aria-expanded="true"]')].map(element =>
        (element.textContent ?? '').replace(/[▶►▸]/g, '').trim()),
      actions: [...(w.__r199Actions ?? [])],
    };
  });
}

async function chooserSnap(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as Round199Window;
    const activeElement = document.activeElement;
    const active = activeElement?.getAttribute('aria-label')
      ? `${activeElement.getAttribute('role')}:${activeElement.getAttribute('aria-label')}`
      : activeElement?.tagName ?? 'BODY';
    return {
      active,
      visible: w.__api.getColumnState().filter(column => !column.hide).map(column => column.colId),
    };
  });
}

async function clickChooserRow(page: Page, label: string, area: 'blank' | 'label'): Promise<void> {
  const point = await page.evaluate(({ text, where }) => {
    const row = Array.from(document.querySelectorAll('[role="treeitem"]')).find(element =>
      (element.getAttribute('aria-label') ?? '').includes(text));
    const labelNode = row?.querySelector('.ag-column-select-column-label, .og-chooser-row-label');
    if (!row || !labelNode) return null;
    const rowRect = row.getBoundingClientRect();
    const labelRect = labelNode.getBoundingClientRect();
    return where === 'blank'
      ? { x: rowRect.right - 10, y: rowRect.top + rowRect.height / 2 }
      : { x: labelRect.left + 8, y: labelRect.top + labelRect.height / 2 };
  }, { text: label, where: area });
  expect(point, `${label} ${area}`).not.toBeNull();
  await page.mouse.click(point!.x, point!.y);
  await page.waitForTimeout(90);
}

for (const key of ['ArrowLeft', 'Escape', 'Shift+Tab']) {
  test(`R199 ${key} keeps the hovered parent closed after the grace timer`, async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await prepare(page);
      await openMenu(page);
      await hoverOption(page, 'ParentA');
      await page.keyboard.press(key);
      await page.waitForTimeout(360);
      expect(await menuSnap(page), side).toMatchObject({
        menus: 1, active: 'menuitem:ParentA', expanded: [],
      });
    }
  });
}

test('R199 ArrowLeft keeps depth-two SubB closed after the grace timer', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    await prepare(page);
    await openMenu(page);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(90);
    await hoverOption(page, 'SubB');
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(360);
    expect(await menuSnap(page), side).toMatchObject({
      menus: 2, active: 'menuitem:SubB', expanded: ['ParentA'],
    });
  }
});

test('R199 dismissing after a sibling hover still transfers to that action', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    await prepare(page);
    await openMenu(page);
    await hoverOption(page, 'ActC');
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(360);
    expect(await menuSnap(page), `${side} settled`).toMatchObject({
      menus: 1, active: 'menuitem:ActC', expanded: [],
    });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(90);
    expect(await menuSnap(page), `${side} action`).toMatchObject({ actions: ['ActC'] });
  }
});

test('R199 chooser leaf blank click only focuses and label click toggles', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    await prepare(page, true);
    await page.evaluate(() => (window as unknown as Round199Window).__api.showColumnChooser());
    await page.waitForTimeout(140);
    await clickChooserRow(page, 'C1', 'blank');
    expect(await chooserSnap(page), `${side} blank`).toMatchObject({
      active: 'treeitem:C1 Column', visible: ['c0', 'c1', 'c2'],
    });
    await clickChooserRow(page, 'C1', 'label');
    expect((await chooserSnap(page)).visible, `${side} label`).toEqual(['c0', 'c2']);
  }
});

test('R199 chooser group blank click preserves visibility and Space toggles once', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    await prepare(page, true);
    await page.evaluate(() => (window as unknown as Round199Window).__api.showColumnChooser());
    await page.waitForTimeout(140);
    await clickChooserRow(page, 'G1', 'blank');
    expect(await chooserSnap(page), `${side} blank`).toMatchObject({
      active: 'treeitem:G1 Column Group', visible: ['c0', 'c1', 'c2'],
    });
    await page.keyboard.press('Space');
    await page.waitForTimeout(90);
    expect((await chooserSnap(page)).visible, `${side} Space`).toEqual(['c2']);
  }
});
