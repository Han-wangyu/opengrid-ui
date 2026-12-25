import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Round205Api {
  showColumnChooser(): void;
  getColumnState(): Array<{ colId: string; hide?: boolean }>;
  updateGridOptions(options: Record<string, unknown>): void;
}

interface Round205Window extends Window {
  __api: Round205Api;
}

type Target = 'G1' | 'C2';
type Area = 'label' | 'center' | 'right';

async function openChooser(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as Round205Window;
    w.__api.updateGridOptions({
      rowData: [{ id: 'r0', c0: 1, c1: 2, c2: 3 }],
      getRowId: (params: { data: { id: string } }) => params.data.id,
      columnDefs: [
        {
          headerName: 'G1', groupId: 'g1',
          children: [
            { colId: 'c0', field: 'c0', headerName: 'C0', width: 100 },
            { colId: 'c1', field: 'c1', headerName: 'C1', width: 100 },
          ],
        },
        { colId: 'c2', field: 'c2', headerName: 'C2', width: 100 },
      ],
    });
    w.__api.showColumnChooser();
  });
  await page.waitForTimeout(160);
}

async function clickRowArea(page: Page, target: Target, area: Area): Promise<void> {
  const point = await page.evaluate(({ text, where }) => {
    const row = Array.from(document.querySelectorAll('[role="treeitem"]')).find(element =>
      (element.getAttribute('aria-label') ?? '').includes(text));
    const label = row?.querySelector('.ag-column-select-column-label, .og-chooser-row-label');
    if (!row || !label) return null;
    const rowRect = row.getBoundingClientRect();
    const labelRect = label.getBoundingClientRect();
    const x = where === 'label' ? labelRect.left + 8
      : where === 'center' ? rowRect.left + rowRect.width / 2
        : rowRect.right - 10;
    const y = rowRect.top + rowRect.height / 2;
    const hit = document.elementFromPoint(x, y);
    return {
      x, y,
      hit: hit ? `${hit.tagName}.${hit.className}` : null,
      labelRight: labelRect.right,
      rowRight: rowRect.right,
    };
  }, { text: target, where: area });
  expect(point, `${target} ${area} point`).not.toBeNull();
  await page.mouse.click(point!.x, point!.y);
  await page.waitForTimeout(100);
}

async function chooserState(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as Round205Window;
    const active = document.activeElement;
    return {
      active: active?.getAttribute('aria-label') ?? active?.tagName ?? 'BODY',
      visible: w.__api.getColumnState().filter(column => !column.hide).map(column => column.colId),
    };
  });
}

for (const target of ['G1', 'C2'] as Target[]) {
  for (const area of ['label', 'center', 'right'] as Area[]) {
    test(`R205 ${target} ${area} click has the REF visibility contract`, async ({ page }) => {
      for (const side of ['reference', 'opengrid'] as Side[]) {
        await gotoSide(page, side);
        await openChooser(page);
        await clickRowArea(page, target, area);
        const state = await chooserState(page);
        const expected = area === 'right'
          ? ['c0', 'c1', 'c2']
          : target === 'G1' ? ['c2'] : ['c0', 'c1'];
        expect(state.visible, `${side} ${target} ${area}`).toEqual(expected);
        if (area === 'right') {
          expect(state.active, `${side} ${target} right focus`).toContain(target);
        }
      }
    });
  }
}
