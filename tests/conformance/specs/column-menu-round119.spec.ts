import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { Side } from './column-menu-driver';
import { setupRound105, type ColumnDef, type RowData } from './round105-keyboard-driver';

interface Sample {
  type: string;
  col: string | null;
  connected: boolean;
  source: string;
  mouseEvent: string;
  rowNode: string;
  role: string | null;
}

interface Round119Window extends Window {
  __api: { showColumnMenu(colId: string): void; updateGridOptions(options: Record<string, unknown>): void };
  __pp: Sample[];
}

const leaf = (colId: string): ColumnDef => ({ colId, field: colId, headerName: colId, width: 120 });
const rows: RowData[] = Array.from({ length: 3 }, (_, index) => ({ id: `r${index}`, b: `b${index}` }));

function menuItem(page: Page, text: string): Locator {
  return page.locator('[role="menuitem"]', { hasText: text }).first();
}

async function wait(page: Page, ms = 180): Promise<void> {
  await page.waitForTimeout(ms);
}

async function installEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as Round119Window;
    w.__pp = [];
    w.__api.updateGridOptions({
      getColumnMenuItems: () => [
        { name: 'Item 0', action: () => undefined },
        { name: 'SubA', subMenu: [{ name: 'A1', action: () => undefined }] },
        { name: 'SubB', subMenu: [{ name: 'B1', action: () => undefined }] },
        { name: 'L1', subMenu: [{ name: 'L2', subMenu: [{ name: 'Leaf', action: () => undefined }] }] },
      ],
      postProcessPopup: (params: {
        type: string;
        column?: { getColId?(): string } | null;
        ePopup: HTMLElement;
        eventSource?: HTMLElement | null;
        mouseEvent?: MouseEvent | null;
        rowNode?: null;
      }) => {
        if (params.type !== 'subMenu') return;
        const source = params.eventSource;
        w.__pp.push({
          type: params.type,
          col: params.column?.getColId?.() ?? null,
          connected: params.ePopup.isConnected,
          source: source ? `${source.getAttribute('role')}:${(source.textContent ?? '').replace(/▶/g, '').trim()}` : 'null',
          mouseEvent: params.mouseEvent === null ? 'null' : params.mouseEvent?.type ?? 'undefined',
          rowNode: params.rowNode === null ? 'null' : String(params.rowNode),
          role: params.ePopup.getAttribute('role'),
        });
      },
    });
  });
  await wait(page);
}

async function openByApi(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as Round119Window).__api.showColumnMenu('b'));
  await wait(page);
  await drain(page);
}

async function drain(page: Page): Promise<Sample[]> {
  return page.evaluate(() => {
    const w = window as unknown as Round119Window;
    const samples = w.__pp.slice();
    w.__pp = [];
    return samples;
  });
}

async function menuCount(page: Page): Promise<number> {
  return page.locator('[role="menu"]').count();
}

async function activeItem(page: Page): Promise<string> {
  return page.evaluate(() => {
    const active = document.activeElement;
    return active?.getAttribute('role') === 'menuitem' ? (active.textContent ?? '').replace(/▶/g, '').trim() : '';
  });
}

function expectSubmenu(samples: Sample[], source: string, mouseEvent = 'undefined'): void {
  expect(samples).toHaveLength(1);
  expect(samples[0]).toMatchObject({
    type: 'subMenu', col: 'b', connected: true, source: `menuitem:${source}`,
    mouseEvent, rowNode: 'null', role: 'presentation',
  });
}

test.describe('M7 round-119 submenu reopen timing', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`keyboard and pointer leave cancel a pending hover open (${side})`, async ({ page }) => {
      await setupRound105(page, side, [leaf('a'), leaf('b')], rows);
      await installEvents(page);
      await openByApi(page);

      await menuItem(page, 'SubA').hover();
      await wait(page, 80);
      await page.keyboard.press('ArrowDown');
      await wait(page, 450);
      expect(await drain(page)).toEqual([]);
      expect(await menuCount(page)).toBe(1);
      expect(await activeItem(page)).toBe('SubB');

      await menuItem(page, 'SubA').hover();
      await wait(page, 80);
      await page.mouse.move(10, 10);
      await wait(page, 450);
      expect(await drain(page)).toEqual([]);
      expect(await menuCount(page)).toBe(1);
    });

    test(`clicking a hover-open parent reprocesses it with the native event (${side})`, async ({ page }) => {
      await setupRound105(page, side, [leaf('a'), leaf('b')], rows);
      await installEvents(page);
      await openByApi(page);

      await menuItem(page, 'SubA').hover();
      await wait(page, 450);
      expectSubmenu(await drain(page), 'SubA');

      await menuItem(page, 'SubA').click();
      await wait(page, 150);
      expectSubmenu(await drain(page), 'SubA', 'click');

      await menuItem(page, 'SubA').click();
      await wait(page, 150);
      const repeated = await drain(page);
      expect(repeated.some(sample => sample.source === 'menuitem:SubA' && sample.mouseEvent === 'click')).toBe(true);
      expect(await menuCount(page)).toBe(2);
    });

    test(`returning to L1 collapses descendants and notifies again (${side})`, async ({ page }) => {
      await setupRound105(page, side, [leaf('a'), leaf('b')], rows);
      await installEvents(page);
      await openByApi(page);

      await menuItem(page, 'L1').hover();
      await wait(page, 450);
      expectSubmenu(await drain(page), 'L1');
      await menuItem(page, 'L2').hover();
      await wait(page, 450);
      expectSubmenu(await drain(page), 'L2');
      expect(await menuItem(page, 'Leaf').count()).toBe(1);

      await menuItem(page, 'L1').hover();
      await wait(page, 450);
      expectSubmenu(await drain(page), 'L1');
      expect(await menuCount(page)).toBe(2);
      expect(await menuItem(page, 'Leaf').count()).toBe(0);
      expect(await activeItem(page)).toBe('L1');
    });
  }
});
