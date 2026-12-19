import { expect, test, type Page } from '@playwright/test';
import {
  activeOptionTrace, containerTrace, editorCount, events, openPage,
  scrollCellIntoView, visibleStatuses,
} from './rich-driver';
import { eachSide } from './rich-sides';

// The typing one-shot dialect (allowTyping without filterListAsync) has no
// fixture column; inject it through setGridOption. Functions cannot cross the
// Playwright boundary, so the column and its values callback are assembled
// inside evaluate from this plain descriptor.
interface InjectedSpec {
  colId: string;
  delay: number;
  mode: 'resolve' | 'reject';
  list: string[];
  typing: boolean;
  async: boolean;
}

interface InjectWindow {
  __api?: {
    startEditingCell(target: Record<string, unknown>): unknown;
    setGridOption(name: string, value: unknown): void;
    getColumnDefs(): unknown[];
  };
  __events?: unknown[];
}

const LIST4 = ['Alpha', 'Beta', 'SlowA', 'SlowB'];

async function injectColumn(
  page: Page, side: 'ref' | 'og', spec: InjectedSpec,
): Promise<void> {
  await page.evaluate(({ side, spec }) => {
    const w = window as unknown as InjectWindow;
    const settle = (resolve: (v: unknown) => void, reject: (e: unknown) => void) => {
      setTimeout(() => {
        if (spec.mode === 'reject') reject(new Error('boom'));
        else resolve(spec.list);
      }, spec.delay);
    };
    const col = {
      colId: spec.colId, field: 'tag', headerName: spec.colId,
      editable: true, width: 150,
      cellEditor: 'agRichSelectCellEditor',
      cellEditorParams: {
        cellHeight: 30,
        valueListMaxHeight: 120,
        ...(spec.typing ? { allowTyping: true } : {}),
        ...(spec.async ? { filterListAsync: true } : {}),
        values: spec.async
          ? () => new Promise(settle)
          : () => new Promise(settle),
      },
    };
    const defs = side === 'ref' ? [col, ...w.__api!.getColumnDefs()] : [col];
    w.__api!.setGridOption('columnDefs', defs);
    w.__events = [];
  }, { side, spec });
}

async function rawStart(
  page: Page, rowIndex: number, colKey: string, key?: string,
): Promise<void> {
  await page.evaluate((params) => {
    (window as unknown as { __api?: { startEditingCell(t: unknown): unknown } })
      .__api?.startEditingCell(params);
  }, { rowIndex, colKey, ...(key ? { key } : {}) });
}

async function waitForLoading(page: Page, side: 'ref' | 'og'): Promise<void> {
  await expect.poll(() => visibleStatuses(page, side), {
    timeout: 1500, intervals: [10, 20, 50],
  }).toEqual(['Loading...']);
}

test.describe('M7 rich-select round-8 review differential regressions', () => {
  test('a typing one-shot RESOLVE picker swallows Enter while Loading, then settles open', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r8EnterResolve', delay: 140, mode: 'resolve',
        list: ['SlowA', 'SlowB'], typing: true, async: false,
      });
      await scrollCellIntoView(page, side, 0, 'r8EnterResolve');
      await rawStart(page, 0, 'r8EnterResolve');
      await waitForLoading(page, side);
      await page.keyboard.press('Enter');
      expect(await editorCount(page, side)).toBe(1);
      expect((await events(page)).map((event) => event.type))
        .toEqual(['cellEditingStarted']);
      await expect.poll(() => containerTrace(page, side), { timeout: 2000 })
        .toMatchObject({ role: 'listbox', optionCount: 2 });
      expect(await visibleStatuses(page, side)).toEqual([]);
      expect(await editorCount(page, side)).toBe(1);
    });
  });

  test('a typing one-shot REJECT picker swallows Enter while Loading and settles hidden', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r8EnterReject', delay: 140, mode: 'reject',
        list: [], typing: true, async: false,
      });
      await scrollCellIntoView(page, side, 0, 'r8EnterReject');
      await rawStart(page, 0, 'r8EnterReject');
      await waitForLoading(page, side);
      await page.keyboard.press('Enter');
      expect(await editorCount(page, side)).toBe(1);
      expect((await events(page)).map((event) => event.type))
        .toEqual(['cellEditingStarted']);
      await expect.poll(() => visibleStatuses(page, side), { timeout: 2000 })
        .toEqual([]);
      expect(await containerTrace(page, side))
        .toMatchObject({ role: 'presentation', optionCount: 0 });
      expect(await editorCount(page, side)).toBe(1);
    });
  });

  test('a full-async picker still commits Enter during its request Loading', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r8AsyncControl', delay: 140, mode: 'resolve',
        list: ['Germany', 'Ghana'], typing: true, async: true,
      });
      await scrollCellIntoView(page, side, 0, 'r8AsyncControl');
      await rawStart(page, 0, 'r8AsyncControl');
      // A filterListAsync picker fires no values() call on open: both sides
      // wait for the first search text behind an empty presentation container.
      expect(await containerTrace(page, side))
        .toMatchObject({ role: 'presentation', optionCount: 0 });
      await page.keyboard.type('g');
      await waitForLoading(page, side);
      await page.keyboard.press('Enter');
      await expect.poll(() => editorCount(page, side), { timeout: 2000 }).toBe(0);
      expect((await events(page)).map((event) => event.type))
        .toContain('cellEditingStopped');
    });
  });

  test('printable keys blind-typed during one-shot Loading replay at settle', async ({ page }) => {
    const cases: [string[], string][] = [
      [['b'], 'Beta'],
      [['s', 's'], 'SlowB'],
      [['s', 'l', 'o'], 'SlowA'],
      [['z'], 'Alpha'],
    ];
    await eachSide(page, async (page, side) => {
      for (const [chars, expected] of cases) {
        await openPage(page, side);
        const colId = `r8Replay${chars.join('')}`;
        await injectColumn(page, side, {
          colId, delay: 150, mode: 'resolve',
          list: LIST4, typing: false, async: false,
        });
        await scrollCellIntoView(page, side, 0, colId);
        await rawStart(page, 0, colId);
        await waitForLoading(page, side);
        for (const char of chars) {
          await page.keyboard.press(char);
          await page.waitForTimeout(25);
        }
        await expect.poll(() => containerTrace(page, side), { timeout: 2000 })
          .toMatchObject({ role: 'listbox', optionCount: 4 });
        expect((await activeOptionTrace(page, side))?.text).toBe(expected);
      }
    });
  });

  test('a blind-typed key on a rejecting one-shot settles on the empty picker safely', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r8ReplayReject', delay: 150, mode: 'reject',
        list: [], typing: false, async: false,
      });
      await scrollCellIntoView(page, side, 0, 'r8ReplayReject');
      await rawStart(page, 0, 'r8ReplayReject');
      await waitForLoading(page, side);
      await page.keyboard.press('b');
      await expect.poll(() => visibleStatuses(page, side), { timeout: 2000 })
        .toEqual([]);
      expect(await containerTrace(page, side))
        .toMatchObject({ role: 'presentation', optionCount: 0 });
      expect(await editorCount(page, side)).toBe(1);
    });
  });

  test('a char-seeded open keeps its buffer when a blind key replays at settle', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r8Seed', delay: 150, mode: 'resolve',
        list: LIST4, typing: false, async: false,
      });
      await scrollCellIntoView(page, side, 0, 'r8Seed');
      await rawStart(page, 0, 'r8Seed', 'b');
      await waitForLoading(page, side);
      await page.keyboard.press('s');
      await expect.poll(() => containerTrace(page, side), { timeout: 2000 })
        .toMatchObject({ role: 'listbox', optionCount: 4 });
      // "bs" matches nothing, so the char-seeded Beta highlight is retained.
      expect((await activeOptionTrace(page, side))?.text).toBe('Beta');
    });
  });
});
