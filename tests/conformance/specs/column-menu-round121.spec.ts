import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Side } from './column-menu-driver';
import { setupRound105, type ColumnDef, type RowData } from './round105-keyboard-driver';

interface VisibleEvent {
  visible: boolean;
  key: string;
  col: string | null;
}

interface Round121Window extends Window {
  __api: {
    showColumnMenu(colId: string): void;
    hidePopupMenu(): void;
    showColumnChooser(): void;
    hideColumnChooser(): void;
    updateGridOptions(options: Record<string, unknown>): void;
  };
  __vis: VisibleEvent[];
}

type Reentry = 'sub-cycle' | 'root-cycle' | 'replace' | 'double';

const leaf = (colId: string): ColumnDef => ({ colId, field: colId, headerName: colId, width: 120 });
const rows: RowData[] = Array.from({ length: 3 }, (_, index) => ({ id: `r${index}`, b: `b${index}` }));

function menuItem(page: Page, text: string) {
  return page.locator('[role="menuitem"]', { hasText: text }).first();
}

async function wait(page: Page, ms = 220): Promise<void> {
  await page.waitForTimeout(ms);
}

async function installMenu(page: Page, reentry?: Reentry): Promise<void> {
  await page.evaluate((mode) => {
    const w = window as unknown as Round121Window;
    w.__vis = [];
    w.__api.updateGridOptions({
      getColumnMenuItems: () => [
        { name: 'SubA', subMenu: [{ name: 'A1', action: () => undefined }] },
        { name: 'SubB', subMenu: [{ name: 'B1', action: () => undefined }] },
        { name: 'Item1', action: () => undefined },
      ],
      onColumnMenuVisibleChanged: (event: {
        visible: boolean;
        key: string;
        column?: { getColId?(): string } | null;
      }) => {
        w.__vis.push({ visible: event.visible, key: event.key, col: event.column?.getColId?.() ?? null });
      },
      postProcessPopup: (params: { type: string }) => {
        const cycle = () => {
          w.__api.showColumnChooser();
          w.__api.hideColumnChooser();
          w.__api.showColumnChooser();
        };
        if (mode === 'root-cycle' && params.type === 'columnMenu') cycle();
        if (params.type !== 'subMenu') return;
        if (mode === 'sub-cycle') cycle();
        if (mode === 'double') {
          w.__api.showColumnChooser();
          w.__api.showColumnChooser();
        }
        if (mode === 'replace') {
          w.__api.showColumnChooser();
          w.__api.hideColumnChooser();
          w.__api.showColumnMenu('a');
        }
      },
    });
  }, reentry);
  await wait(page);
}

async function openMenu(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as Round121Window).__api.showColumnMenu('b'));
  await wait(page);
  await page.evaluate(() => { (window as unknown as Round121Window).__vis = []; });
}

async function openSubmenu(page: Page): Promise<void> {
  await page.keyboard.press('ArrowRight');
  await wait(page, 280);
}

async function hideChooser(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as Round121Window).__api.hideColumnChooser());
  await wait(page);
}

async function visibleEvents(page: Page): Promise<VisibleEvent[]> {
  return page.evaluate(() => (window as unknown as Round121Window).__vis.slice());
}

async function activeLabel(page: Page): Promise<string> {
  return page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null;
    if (element?.getAttribute('role') === 'columnheader') {
      return `columnheader:${element.getAttribute('col-id') ?? element.getAttribute('data-og-col-id')}`;
    }
    return element?.textContent?.replace(/▶/g, '').trim() || element?.tagName.toLowerCase() || '';
  });
}

async function prepare(page: Page, side: Side, reentry?: Reentry): Promise<void> {
  await setupRound105(page, side, [leaf('a'), leaf('b')], rows);
  await installMenu(page, reentry);
  await openMenu(page);
}

test.describe('M7 round-121 focused leave and deferred chooser requests', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`leaving a focused child keeps Escape working layer by layer (${side})`, async ({ page }) => {
      await prepare(page, side);
      await openSubmenu(page);
      await menuItem(page, 'A1').hover();
      await page.mouse.move(10, 10);
      await wait(page);
      await expect(page.locator('[role="menu"]:visible')).toHaveCount(2);
      expect(await activeLabel(page)).toBe('A1');

      await page.keyboard.press('Escape');
      await wait(page, 80);
      await expect(page.locator('[role="menu"]:visible')).toHaveCount(1);
      expect(await activeLabel(page)).toBe('SubA');
      await page.keyboard.press('Escape');
      await wait(page);
      await expect(page.locator('[role="menu"]:visible')).toHaveCount(0);
      expect(await activeLabel(page)).toBe('columnheader:b');
      const closes = (await visibleEvents(page)).filter(event => event.key === 'columnMenu' && !event.visible);
      expect(closes).toHaveLength(1);
      expect(closes[0]?.col).toBe('b');
    });

    for (const mode of ['sub-cycle', 'root-cycle'] as Reentry[]) {
      test(`show/hide/show chooser survives ${mode} reentrancy (${side})`, async ({ page }) => {
        await prepare(page, side, mode);
        if (mode === 'sub-cycle') await openSubmenu(page);
        await expect(page.locator('[role="dialog"]')).toHaveCount(1);
        await hideChooser(page);
        await expect(page.locator('[role="dialog"]')).toHaveCount(0);
      });
    }

    test(`replacement clears stale close state and announces the replaced menu (${side})`, async ({ page }) => {
      await prepare(page, side, 'replace');
      await openSubmenu(page);
      await expect(page.locator('[role="dialog"]')).toHaveCount(0);
      if (side === 'opengrid') {
        const closes = (await visibleEvents(page)).filter(event => event.key === 'columnMenu' && !event.visible);
        expect(closes).toEqual([{ visible: false, key: 'columnMenu', col: 'b' }]);
      }

      await page.evaluate(() => (window as unknown as Round121Window).__api.showColumnChooser());
      await wait(page);
      await expect(page.locator('[role="dialog"]')).toHaveCount(1);
      await hideChooser(page);
      await expect(page.locator('[role="dialog"]')).toHaveCount(0);
    });

    test(`double deferred chooser still closes the prior menu announcement once (${side})`, async ({ page }) => {
      await prepare(page, side, 'double');
      await openSubmenu(page);
      await expect(page.locator('[role="dialog"]')).toHaveCount(1);
      await hideChooser(page);
      await page.evaluate(() => (window as unknown as Round121Window).__api.hidePopupMenu());
      await wait(page);
      await expect(page.locator('[role="menu"]:visible')).toHaveCount(0);

      const events = await visibleEvents(page);
      expect(events.filter(event => event.key === 'columnMenu' && !event.visible && event.col === 'b')).toHaveLength(1);
      expect(events.some(event => event.key === 'columnChooser' && !event.visible)).toBe(true);
    });
  }
});
