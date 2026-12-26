import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { setupRound105, type ColumnDef } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

interface TestApi {
  showColumnChooser(): void;
  showColumnMenu(id: string): void;
  getColumnState(): Array<{ colId: string; sort?: string | null }>;
  updateGridOptions(options: {
    columnDefs: ColumnDef[];
    postProcessPopup?: (params: {
      type: string;
      eventSource?: unknown;
      column?: { getColId(): string } | null;
    }) => void;
  }): void;
}

interface ProbeWindow extends Window {
  __api: TestApi;
  __r218Sources: string[];
}

const defs: ColumnDef[] = [
  { colId: 'c0', field: 'c0', headerName: 'Alpha', width: 120 },
  { colId: 'c1', field: 'c1', headerName: 'Beta', width: 120 },
];

async function prepare(page: Page, side: Side, action?: 'input' | 'header'): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 700 });
  await setupRound105(page, side, defs, [{ id: 'r0', c0: 1, c1: 2 }]);
  await page.evaluate(({ focusTarget, defs: columnDefs }) => {
    const w = window as unknown as ProbeWindow;
    w.__r218Sources = [];
    const input = document.createElement('input');
    input.id = 'ext-input';
    document.body.appendChild(input);
    const columnDefsWithActions = columnDefs.map((def, index) => {
      if (index !== 0 || !focusTarget) return def;
      return {
        ...def,
        columnMenuItems: [{
          name: 'FocusExternalAndChooser',
          action: () => {
            if (focusTarget === 'input') {
              document.getElementById('ext-input')?.focus();
            } else {
              const header = document.querySelector<HTMLElement>(
                '[role="columnheader"][col-id="c1"], [role="columnheader"][data-og-col-id="c1"]',
              );
              header?.focus();
            }
            w.__api.showColumnChooser();
          },
        }],
      };
    });
    w.__api.updateGridOptions({
      columnDefs: columnDefsWithActions,
      postProcessPopup: (params) => {
        if (params.type !== 'columnChooser') return;
        const source = params.eventSource as Element | null | undefined;
        const header = source?.closest?.('[role="columnheader"]');
        const headerId = header?.getAttribute('col-id')
          ?? header?.getAttribute('data-og-col-id');
        const sourceTag = !source ? 'BODY'
          : source === document.body ? 'BODY'
            : source.closest?.('[role="menuitem"]') ? 'MENU'
              : source.id ? `#${source.id}` : `HDR:${headerId ?? 'none'}`;
        w.__r218Sources.push(sourceTag);
      },
    });
  }, { focusTarget: action ?? null, defs });
  await page.waitForTimeout(160);
}

async function openFirstActionChooser(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as ProbeWindow).__api.showColumnMenu('c0'));
  await page.waitForTimeout(120);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(160);
  await expect(page.locator('[role="dialog"]:visible')).toHaveCount(1);
}

async function activeId(page: Page): Promise<string | null> {
  return page.evaluate(() => document.activeElement?.id || null);
}

test.describe('M7 round-218 chooser live external restore target', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`custom action preserves focused external input after Escape (${side})`, async ({ page }) => {
      await prepare(page, side, 'input');
      await openFirstActionChooser(page);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(120);
      await page.keyboard.type('hi');
      await expect(page.locator('#ext-input')).toHaveValue('hi');
      expect(await activeId(page)).toBe('ext-input');
      expect(await page.evaluate(() => (window as unknown as ProbeWindow).__r218Sources)).toEqual(['#ext-input']);
    });

    test(`repeated chooser adopts newly focused external input (${side})`, async ({ page }) => {
      await prepare(page, side);
      await page.evaluate(() => {
        const btn = document.createElement('button');
        btn.id = 'ext-btn';
        document.body.appendChild(btn);
      });
      await page.locator('#ext-btn').focus();
      await page.evaluate(() => (window as unknown as ProbeWindow).__api.showColumnChooser());
      await page.waitForTimeout(150);
      await page.locator('#ext-input').focus();
      await page.evaluate(() => (window as unknown as ProbeWindow).__api.showColumnChooser());
      await page.waitForTimeout(150);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(120);
      await page.keyboard.type('ok');
      await expect(page.locator('#ext-input')).toHaveValue('ok');
      expect(await activeId(page)).toBe('ext-input');
      expect(await page.evaluate(() => (window as unknown as ProbeWindow).__r218Sources)).toEqual(['#ext-btn', '#ext-input']);
    });

    test(`header focus chosen before chooser drives Enter after Escape (${side})`, async ({ page }) => {
      await prepare(page, side, 'header');
      await openFirstActionChooser(page);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(120);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(140);
      const state = await page.evaluate(() => (window as unknown as ProbeWindow).__api.getColumnState());
      expect(state.map(column => [column.colId, column.sort ?? null])).toEqual([
        ['c0', null],
        ['c1', 'asc'],
      ]);
      expect(await page.evaluate(() => (window as unknown as ProbeWindow).__r218Sources)).toEqual(['HDR:c1']);
    });

    test(`direct menu-to-chooser uses the active menu item as source (${side})`, async ({ page }) => {
      await prepare(page, side);
      await page.evaluate(() => (window as unknown as ProbeWindow).__api.showColumnMenu('c0'));
      await page.waitForTimeout(140);
      await page.evaluate(() => (window as unknown as ProbeWindow).__api.showColumnChooser());
      await page.waitForTimeout(160);
      expect(await page.evaluate(() => (window as unknown as ProbeWindow).__r218Sources)).toEqual(['MENU']);
    });

    test(`chooser replacement separates body source from prior restore target (${side})`, async ({ page }) => {
      await prepare(page, side);
      await page.evaluate(() => {
        const btn = document.createElement('button');
        btn.id = 'ext-btn';
        document.body.appendChild(btn);
      });
      await page.locator('#ext-btn').focus();
      await page.evaluate(() => (window as unknown as ProbeWindow).__api.showColumnChooser());
      await page.waitForTimeout(150);
      await page.locator('[role="dialog"] input[type="text"]').first().focus();
      await page.evaluate(() => (window as unknown as ProbeWindow).__api.showColumnChooser());
      await page.waitForTimeout(150);
      expect(await page.evaluate(() => (window as unknown as ProbeWindow).__r218Sources)).toEqual(['#ext-btn', 'BODY']);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(120);
      expect(await activeId(page)).toBe('ext-btn');
    });

    test(`built-in Choose Columns handoff keeps its header source (${side})`, async ({ page }) => {
      await prepare(page, side);
      await page.evaluate(() => (window as unknown as ProbeWindow).__api.showColumnMenu('c0'));
      await page.waitForTimeout(120);
      const item = page.locator('.ag-menu-option, .og-menu-option')
        .filter({ hasText: 'Choose Columns' }).first();
      await item.scrollIntoViewIfNeeded();
      await item.click();
      await page.waitForTimeout(160);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(120);
      expect(await page.evaluate(() => (window as unknown as ProbeWindow).__r218Sources)).toEqual(['HDR:c0']);
      expect(await page.evaluate(() => {
        const header = document.activeElement?.closest?.('[role="columnheader"]');
        return header?.getAttribute('col-id') ?? header?.getAttribute('data-og-col-id');
      })).toBe('c0');
    });
  }
});
