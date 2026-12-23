import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Side } from './column-menu-driver';
import { setupRound105, type ColumnDef, type RowData } from './round105-keyboard-driver';

interface VisibleEvent {
  visible: boolean;
  key: string;
  col: string | null;
}

interface Round122Window extends Window {
  __api: {
    showColumnMenu(colId: string): void;
    hidePopupMenu(): void;
    showColumnChooser(): void;
    hideColumnChooser(): void;
    setColumnsVisible(colIds: string[], visible: boolean): void;
    getColumn(colId: string): { isVisible(): boolean } | undefined;
    updateGridOptions(options: Record<string, unknown>): void;
  };
  __vis: VisibleEvent[];
}

type MutationMode = 'after-hide' | 'before-hide' | 'chooser-mount' | 'root';
type Replacement = 'other-column' | 'same-column';

const leaf = (colId: string): ColumnDef => ({ colId, field: colId, headerName: colId, width: 120 });
const rows: RowData[] = Array.from({ length: 3 }, (_, index) => ({
  id: `r${index}`, a: `a${index}`, b: `b${index}`, c: `c${index}`,
}));
const wait = (page: Page, ms = 220): Promise<void> => page.waitForTimeout(ms);

async function install(page: Page, mode: MutationMode | Replacement): Promise<void> {
  await page.evaluate((currentMode) => {
    const w = window as unknown as Round122Window;
    w.__vis = [];
    let replacementDone = false;
    const mutate = () => w.__api.setColumnsVisible(['c'], false);
    const showHide = () => {
      w.__api.showColumnChooser();
      w.__api.hideColumnChooser();
    };
    w.__api.updateGridOptions({
      getColumnMenuItems: () => [
        { name: 'SubA', subMenu: [{ name: 'A1', action: () => undefined }] },
        { name: 'Item1', action: () => undefined },
      ],
      onColumnMenuVisibleChanged: (event: {
        visible: boolean;
        key: string;
        column?: { getColId?(): string } | null;
      }) => {
        w.__vis.push({ visible: event.visible, key: event.key, col: event.column?.getColId?.() ?? null });
      },
      postProcessPopup: (params: { type: string; column?: { getColId?(): string } | null }) => {
        if ((currentMode === 'other-column' || currentMode === 'same-column')
          && params.type === 'columnMenu' && params.column?.getColId?.() === 'a' && !replacementDone) {
          replacementDone = true;
          w.__api.showColumnMenu(currentMode === 'other-column' ? 'c' : 'a');
          return;
        }
        if (currentMode === 'root' && params.type === 'columnMenu') {
          showHide();
          mutate();
          return;
        }
        if (currentMode === 'chooser-mount' && params.type === 'subMenu') showHide();
        else if (currentMode === 'chooser-mount' && params.type === 'columnChooser') mutate();
        if (params.type !== 'subMenu') return;
        if (currentMode === 'after-hide') {
          showHide();
          mutate();
        } else if (currentMode === 'before-hide') {
          w.__api.showColumnChooser();
          mutate();
          w.__api.hideColumnChooser();
        }
      },
    });
  }, mode);
  await wait(page);
}

async function prepare(page: Page, side: Side, mode: MutationMode | Replacement): Promise<void> {
  await setupRound105(page, side, [leaf('a'), leaf('b'), leaf('c')], rows);
  await install(page, mode);
  await page.evaluate(() => (window as unknown as Round122Window).__api.showColumnMenu('b'));
  await wait(page);
}

async function openSubmenu(page: Page): Promise<void> {
  await page.keyboard.press('ArrowRight');
  await wait(page, 280);
}

async function dispatchContextMenu(page: Page, side: Side, colId: string): Promise<void> {
  await page.evaluate(({ currentSide, id }) => {
    const selector = currentSide === 'reference'
      ? `[role="columnheader"][col-id="${id}"]`
      : `[role="columnheader"][data-og-col-id="${id}"]`;
    document.querySelector<HTMLElement>(selector)?.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
    );
  }, { currentSide: side, id: colId });
}

async function visibleEvents(page: Page): Promise<VisibleEvent[]> {
  return page.evaluate(() => (window as unknown as Round122Window).__vis.slice());
}

test.describe('M7 round-122 popup mutation identity and replaced columns', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const mode of ['after-hide', 'before-hide', 'chooser-mount'] as MutationMode[]) {
      test(`column-state mutation preserves deferred chooser close: ${mode} (${side})`, async ({ page }) => {
        await prepare(page, side, mode);
        await openSubmenu(page);

        await expect(page.locator('[role="dialog"]')).toHaveCount(0);
        expect(await page.evaluate(() => {
          const w = window as unknown as Round122Window;
          return w.__api.getColumn('c')?.isVisible();
        })).toBe(false);
        const events = await visibleEvents(page);
        expect(events.some(event => event.key === 'columnChooser' && event.visible)).toBe(true);
        expect(events.some(event => event.key === 'columnChooser' && !event.visible)).toBe(true);
      });
    }

    test(`root menu mutation preserves deferred chooser close (${side})`, async ({ page }) => {
      await prepare(page, side, 'root');

      await expect(page.locator('[role="dialog"]')).toHaveCount(0);
      const events = await visibleEvents(page);
      expect(events.filter(event => event.key === 'columnChooser' && event.visible).length).toBeGreaterThan(0);
      expect(events.filter(event => event.key === 'columnChooser' && !event.visible).length).toBeGreaterThan(0);
    });

    for (const mode of ['other-column', 'same-column'] as Replacement[]) {
      test(`re-entrant contextmenu replacement closes the replaced column announcement: ${mode} (${side})`, async ({ page }) => {
        const target = mode === 'other-column' ? 'c' : 'a';
        await prepare(page, side, mode);
        await page.evaluate(() => { (window as unknown as Round122Window).__vis = []; });

        await dispatchContextMenu(page, side, 'a');
        await wait(page);
        const events = await visibleEvents(page);
        const replacedCloses = events.filter(event => event.key === 'columnMenu' && !event.visible && event.col === 'b');
        expect(replacedCloses).toHaveLength(1);
        expect(events.some(event => event.key === 'columnMenu' && event.visible && event.col === target)).toBe(true);
      });
    }
  }
});
