import { expect, test, type Page } from '@playwright/test';
import {
  chooserTreeTrace,
  chooserVisibleRows,
  gotoSide,
  noMatchesState,
  type Side,
  widgetState,
} from './column-menu-driver';

// F83-F92: differential column-chooser gates. The chooser is the same
// 300x300 dialog whether opened standalone or from a menu token; gates use
// the standalone api entry and compare ARIA tree contracts and grid state.

const CHOOSER = '[role="dialog"][aria-label="Choose Columns"]';
const SEARCH_LABEL = 'Search columns';
const SELECT_ALL_LABEL = 'Toggle All Columns Visibility';
const EXPAND_LABELS = ['Collapse All Column Groups', 'Expand All Column Groups'] as const;

async function openChooser(page: Page, params?: Record<string, boolean>): Promise<void> {
  await page.evaluate((arg) => {
    (window as unknown as { __api: { showColumnChooser(p?: unknown): void } }).__api.showColumnChooser(arg);
  }, params);
  await page.waitForSelector(CHOOSER, { state: 'visible' });
}

async function typeSearch(page: Page, text: string): Promise<void> {
  await page.locator(`[aria-label="${SEARCH_LABEL}"]`).click();
  await page.keyboard.type(text, { delay: 40 });
}

async function settle(page: Page): Promise<void> {
  await page.waitForTimeout(900);
}

test.describe('M7 column chooser differential gates', () => {
  test('F83 centered 300x300 dialog with the Choose Columns accessible name', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await openChooser(page);
      const box = await page.locator(CHOOSER).boundingBox();
      expect(box?.width, side).toBe(300);
      expect(box?.height, side).toBe(300);
    }
  });

  test('F84 default tree: group and leaves in order with 1-based levels', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await openChooser(page);
      const trace = await chooserTreeTrace(page);
      expect(trace.map(row => row.label), side).toEqual([
        'Id Column',
        'Name Column',
        'City Column',
        'Metrics Column Group',
        'Score Column',
        'Rank Column',
      ]);
      expect(trace.map(row => row.level), side).toEqual([1, 1, 1, 1, 2, 2]);
      expect(trace.find(row => row.label === 'Metrics Column Group')?.expanded, side).toBe('true');
    }
  });

  test('F85 leaf toggle hides the column and drives select-all to mixed state', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await openChooser(page);
      await page.locator(`${CHOOSER} [aria-label="Id Column"] input[type="checkbox"]`).click();
      const hidden = await page.evaluate(() => {
        const grid = window as unknown as { __api: { getColumnState(): Array<{ colId: string; hide?: boolean }> } };
        return grid.__api.getColumnState().find(c => c.colId === 'id')?.hide === true;
      });
      expect(hidden, side).toBe(true);
      const mixed = await page.evaluate((arg) => {
        const dlg = document.querySelector(arg.selector)!;
        const input = dlg.querySelector(`[aria-label="${arg.label}"]`) as HTMLInputElement;
        return input.indeterminate;
      }, { selector: CHOOSER, label: SELECT_ALL_LABEL });
      expect(mixed, side).toBe(true);
    }
  });

  test('F86 group toggle flips every leaf in the group together', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await openChooser(page);
      await page.locator(`${CHOOSER} [aria-label="Metrics Column Group"] input[type="checkbox"]`).click();
      const hiddenIds = await page.evaluate(() => {
        const grid = window as unknown as { __api: { getColumnState(): Array<{ colId: string; hide?: boolean }> } };
        return grid.__api.getColumnState().filter(c => c.hide).map(c => c.colId).sort();
      });
      expect(hiddenIds, side).toEqual(['rank', 'score']);
    }
  });

  test('F87 select-all hides then restores every leaf', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await openChooser(page);
      await page.locator(`[aria-label="${SELECT_ALL_LABEL}"]`).click();
      let hiddenCount = await page.evaluate(() => {
        const g = window as unknown as { __api: { getColumnState(): Array<{ hide?: boolean }> } };
        return g.__api.getColumnState().filter(c => c.hide).length;
      });
      expect(hiddenCount, side).toBe(5);
      await page.locator(`[aria-label="${SELECT_ALL_LABEL}"]`).click();
      hiddenCount = await page.evaluate(() => {
        const g = window as unknown as { __api: { getColumnState(): Array<{ hide?: boolean }> } };
        return g.__api.getColumnState().filter(c => c.hide).length;
      });
      expect(hiddenCount, side).toBe(0);
    }
  });

  test('F88 settled search keeps matching ancestors and ends in an empty No matches state', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await openChooser(page);
      await typeSearch(page, 'sco');
      await settle(page);
      expect(await chooserVisibleRows(page), `${side} sco rows`).toBe(2);
      expect((await chooserTreeTrace(page)).map(r => r.label), side).toEqual([
        'Metrics Column Group',
        'Score Column',
      ]);
      await page.locator(`[aria-label="${SEARCH_LABEL}"]`).fill('');
      await typeSearch(page, 'zzzz');
      await settle(page);
      expect(await chooserVisibleRows(page), `${side} zero rows`).toBe(0);
      expect(await noMatchesState(page), side).toEqual({ present: true, display: 'block' });
    }
  });

  test('F89 No matches node stays mounted and hidden while rows exist', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await openChooser(page);
      expect(await noMatchesState(page), side).toEqual({ present: true, display: 'none' });
    }
  });

  test('F90 chooser params suppress one widget at a time and all three hide the header', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      const cases: Array<[string, string]> = [
        ['suppressColumnFilter', SEARCH_LABEL],
        ['suppressColumnSelectAll', SELECT_ALL_LABEL],
        ['suppressColumnExpandAll', EXPAND_LABELS[0]],
      ];
      for (const [flag, label] of cases) {
        await openChooser(page, { [flag]: true });
        const state = await widgetState(page, label);
        expect(state.hidden, `${side} ${flag}`).toBe(true);
        expect(state.ariaHidden, `${side} ${flag}`).toBe('true');
        await page.evaluate(() => {
          (window as unknown as { __api: { hideColumnChooser(): void } }).__api.hideColumnChooser();
        });
      }
      await page.evaluate(() => (window as unknown as { __showSuppressedChooser(): void }).__showSuppressedChooser());
      await page.waitForSelector(CHOOSER, { state: 'visible' });
      const headerHidden = await page.evaluate((selector) => {
        const dlg = document.querySelector(selector)!;
        const header = dlg.querySelector('.ag-column-select-header, .og-chooser-header')!;
        return getComputedStyle(header).display === 'none';
      }, CHOOSER);
      expect(headerHidden, side).toBe(true);
    }
  });

  test('F91 flat column trees hide the expand widget automatically', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await page.evaluate(() => (window as unknown as { __showFlatChooser(): void }).__showFlatChooser());
      await page.waitForSelector(CHOOSER, { state: 'visible' });
      // With zero groups the expand control rests in the collapsed-label state
      // but is effectively hidden on both sides.
      const expand = await widgetState(page, EXPAND_LABELS[0]);
      expect(expand.exists, side).toBe(true);
      expect(expand.hidden, side).toBe(true);
      const selectAll = await widgetState(page, SELECT_ALL_LABEL);
      expect(selectAll.hidden, side).toBe(false);
    }
  });

  test('F92 contractColumnSelection opens with the group collapsed', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await openChooser(page, { contractColumnSelection: true });
      const group = (await chooserTreeTrace(page)).find(row => row.label === 'Metrics Column Group');
      expect(group?.expanded, side).toBe('false');
      expect(await chooserVisibleRows(page), side).toBe(4);
    }
  });
});
