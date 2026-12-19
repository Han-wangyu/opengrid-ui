import { expect, test, type Page } from '@playwright/test';
import {
  clickCell,
  clickHeader,
  composeIme,
  dblclickCellDontWait,
  destroyGrid,
  editorCount,
  editorInCell,
  editorInCellSelector,
  events,
  focusInfo,
  mountedMaxBody,
  openGrid,
  pressInEditor,
  resetEvents,
  R0_NAME,
  R0_SCORE,
  rowData,
  snapshot,
  startEditingCell,
  tryStartEditingCell,
  updateGridOptions,
  waitForEditorsClosed,
  type SideName,
} from './full-row-driver';

// Round-1 differential regressions: numeric seed rules, header roving, IME,
// zero-editable refusal, API restart, destroy teardown and virtualization.
test.describe('M7 full-row round-1 parity regressions', () => {
  const collectErrors = (page: Page): string[] => {
    const pageErrors: string[] = [];
    page.on('pageerror', err => pageErrors.push(err.message));
    return pageErrors;
  };

  test('F19: printable seeds on a numeric cell: a digit opens "5", a letter opens an empty box', async ({ page }) => {
    const run = async (side: SideName, key: string) => {
      const pageErrors = collectErrors(page);
      await openGrid(page, side);
      await clickCell(page, side, R0_SCORE);
      await resetEvents(page);
      await page.keyboard.type(key);
      await page.waitForTimeout(80);
      return {
        editors: await editorCount(page, side),
        scoreVal: await editorInCell(page, side, R0_SCORE).inputValue(),
        types: (await events(page)).map(event => event.type),
        pageErrors,
      };
    };
    for (const key of ['5', 'a']) {
      const reference = await run('ref', key);
      const opengrid = await run('og', key);
      expect(opengrid).toEqual(reference);
      expect(opengrid.editors).toBe(4);
      expect(opengrid.scoreVal).toBe(key === '5' ? '5' : '');
      expect(opengrid.pageErrors).toEqual([]);
    }
  });

  test('F20: API numeric key rules — digit seeds, multi-char key ignored, sign opens empty', async ({ page }) => {
    const run = async (side: SideName) => {
      const pageErrors = collectErrors(page);
      await openGrid(page, side);
      const observed: Record<string, string> = {};
      for (const key of ['5', 'abc', '.']) {
        await resetEvents(page);
        await startEditingCell(page, { ...R0_SCORE, key });
        observed[key] = await editorInCell(page, side, R0_SCORE).inputValue();
        await pressInEditor(page, side, 'Escape');
        await waitForEditorsClosed(page, side);
      }
      return { observed, pageErrors };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.observed).toEqual({ '5': '5', abc: '10', '.': '' });
  });

  test('F21: a rejected letter on a number box commits null on Enter', async ({ page }) => {
    const run = async (side: SideName) => {
      const pageErrors = collectErrors(page);
      await openGrid(page, side);
      await clickCell(page, side, R0_SCORE);
      await page.keyboard.type('a');
      await page.waitForTimeout(80);
      await resetEvents(page);
      await pressInEditor(page, side, 'Enter');
      return { ...await snapshot(page), row0: (await rowData(page))[0], pageErrors };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.row0?.score).toBeNull();
    expect(opengrid.types).toContain('cellValueChanged');
    expect(opengrid.pageErrors).toEqual([]);
  });

  test('F22: keyboard roving walks body, pinned-top, header and back; header keys never edit', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await clickCell(page, side, R0_NAME);
      const steps: unknown[] = [];
      for (const key of ['ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowDown']) {
        await page.keyboard.press(key);
        await page.waitForTimeout(40);
        steps.push({ key, focus: await focusInfo(page) });
      }
      await clickHeader(page, side, 'city');
      await page.waitForTimeout(40);
      const afterHeaderClick = await focusInfo(page);
      await resetEvents(page);
      await page.keyboard.press('Enter');
      await page.keyboard.press('F2');
      await page.keyboard.type('a');
      await page.waitForTimeout(60);
      const headerNoEdit = { editors: await editorCount(page, side), types: (await events(page)).map(e => e.type) };
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(40);
      return { steps, afterHeaderClick, headerNoEdit, afterHeaderDown: await focusInfo(page) };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.steps[1]).toMatchObject({ focus: { header: true, col: 'name' } });
    expect(opengrid.steps[3]).toMatchObject({ focus: { header: true, col: 'city' } });
    expect(opengrid.steps[5]).toMatchObject({ focus: { header: false, col: 'city', rowIndex: 0 } });
    expect(opengrid.headerNoEdit).toEqual({ editors: 0, types: [] });
  });

  test('F23: an IME compositionend flushes the committed text and Enter persists it', async ({ page }) => {
    const run = async (side: SideName) => {
      const pageErrors = collectErrors(page);
      await openGrid(page, side);
      await clickCell(page, side, R0_NAME);
      await page.keyboard.press('Enter');
      await waitForStartedLocal(page);
      const selector = editorInCellSelector(side, R0_NAME);
      await composeIme(page, selector, '你好');
      await resetEvents(page);
      await page.locator(selector).first().press('Enter');
      return { ...await snapshot(page), row0Name: (await rowData(page))[0]?.name, pageErrors };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.row0Name).toBe('你好');
    expect(opengrid.types).toContain('cellValueChanged');
    expect(opengrid.pageErrors).toEqual([]);
  });

  test('F24: a row with no editable columns refuses API starts and dblclick gestures', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await updateGridOptions(page, { defaultColDef: { editable: false } });
      await page.waitForTimeout(50);
      await resetEvents(page);
      await tryStartEditingCell(page, R0_NAME);
      await events(page);
      const afterApi = { editors: await editorCount(page, side), types: (await events(page)).map(e => e.type) };
      await resetEvents(page);
      await dblclickCellDontWait(page, side, { rowIndex: 1, colId: 'name' });
      await events(page);
      const afterDbl = { editors: await editorCount(page, side), types: (await events(page)).map(e => e.type) };
      return { afterApi, afterDbl };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.afterApi).toEqual({ editors: 0, types: [] });
    expect(opengrid.afterDbl).toEqual({ editors: 0, types: [] });
  });

  test('F25: an API call on the active row restarts the whole session, with or without a seed key', async ({ page }) => {
    const run = async (side: SideName, key: string | undefined) => {
      await openGrid(page, side);
      await startEditingCell(page, R0_NAME);
      await resetEvents(page);
      await startEditingCell(page, { rowIndex: 0, colId: 'city', ...(key !== undefined ? { key } : {}) });
      return {
        cityVal: await editorInCell(page, side, { rowIndex: 0, colId: 'city' }).inputValue(),
        ...await snapshot(page),
      };
    };
    for (const key of ['Z', undefined]) {
      const reference = await run('ref', key);
      const opengrid = await run('og', key);
      expect(opengrid).toEqual(reference);
      expect(opengrid.types).toEqual([
        'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped',
        'rowEditingStopped', 'rowEditingStarted',
        'cellEditingStarted', 'cellEditingStarted', 'cellEditingStarted', 'cellEditingStarted',
      ]);
      expect(opengrid.cityVal).toBe(key === 'Z' ? 'Z' : 'London');
    }
  });

  test('F26: destroy() mid-session emits exactly one rowEditingStopped and drops the drafts', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await startEditingCell(page, { rowIndex: 1, colId: 'name' });
      await resetEvents(page);
      await destroyGrid(page);
      await page.waitForTimeout(100);
      return { editors: await page.locator(side === 'ref'
        ? '#grid .ag-cell-inline-editing input'
        : '#grid .og-row-cell-editor').count(), types: (await events(page)).map(e => e.type) };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.types).toEqual(['rowEditingStopped']);
    expect(opengrid.editors).toBe(0);
  });

  test('F27: Tab crosses into a virtualized-out row, reveals it and opens a fresh session', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      const many = Array.from({ length: 30 }, (_, i) => ({
        id: `m${i + 1}`, name: `User${i + 1}`, city: `City${i + 1}`, score: (i + 1) * 10,
      }));
      await page.evaluate(rows => {
        const w = window as unknown as {
          __rows: unknown;
          __api?: { updateGridOptions(options: Record<string, unknown>): void };
          __resetEvents?: () => void;
        };
        w.__rows = rows;
        w.__api?.updateGridOptions({ rowData: rows, pinnedTopRowData: [], pinnedBottomRowData: [] });
        w.__resetEvents?.();
      }, many);
      await page.waitForTimeout(150);
      const lastMounted = await mountedMaxBody(page, side);
      expect(lastMounted).toBeLessThan(29);
      await startEditingCell(page, { rowIndex: lastMounted, colId: 'upper' });
      await resetEvents(page);
      await page.keyboard.press('Tab');
      await page.waitForTimeout(250);
      const list = await events(page);
      const focus = await focusInfo(page);
      return {
        lastMounted,
        editors: await editorCount(page, side),
        types: list.map(e => e.type),
        // Absolute indices track each engine's own viewport size; compare the
        // crossing as a one-row-past-boundary structure instead of raw numbers.
        crossedToNext: list.find(e => e.type === 'rowEditingStarted')?.rowIndex === lastMounted + 1,
        focus: { ...focus, rowIndex: focus.rowIndex === null ? null : focus.rowIndex - lastMounted },
      };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    // Mounted-row counts differ legitimately between engine viewports; compare
    // the crossing structure and anchor each side against its own boundary.
    expect({ ...opengrid, lastMounted: undefined }).toEqual({ ...reference, lastMounted: undefined });
    expect(opengrid.crossedToNext).toBe(true);
    expect(reference.crossedToNext).toBe(true);
    expect(opengrid.editors).toBe(4);
    expect(opengrid.types).toContain('rowEditingStarted');
  });

  test('F28: reentrant destroy() inside a queued listener drains once without page errors', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    const run = async (side: SideName) => {
      pageErrors.length = 0;
      await openGrid(page, side);
      await startEditingCell(page, { rowIndex: 1, colId: 'name' });
      await resetEvents(page);
      await page.evaluate(() => {
        const w = window as unknown as { __api: {
          addEventListener(type: string, listener: () => void): void;
          destroy(): void;
        }; __reentrant: { listenerCount: number; caught: string | null } };
        w.__reentrant = { listenerCount: 0, caught: null };
        w.__api.addEventListener('rowEditingStopped', () => {
          w.__reentrant.listenerCount += 1;
          w.__api.destroy();
        });
        try {
          w.__api.destroy();
        } catch (error) {
          w.__reentrant.caught = `${(error as Error).name}: ${(error as Error).message}`;
        }
      });
      await page.waitForTimeout(100);
      const reentrant = await page.evaluate(() =>
        (window as unknown as { __reentrant: { listenerCount: number; caught: string | null } }).__reentrant);
      const stopCount = (await events(page)).filter(event => event.type === 'rowEditingStopped').length;
      const isDestroyed = await page.evaluate(() =>
        (window as unknown as { __api: { isDestroyed(): boolean } }).__api.isDestroyed());
      return { ...reentrant, stopCount, isDestroyed };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid).toMatchObject({ listenerCount: 1, caught: null, stopCount: 1, isDestroyed: true });
    expect(pageErrors).toEqual([]);
  });
});

async function waitForStartedLocal(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    (window as unknown as { __events?: { type: string }[] }).__events?.some(event => event.type === 'rowEditingStarted') === true);
}
