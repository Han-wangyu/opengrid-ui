import { expect, test } from '@playwright/test';
import { setupRound105 } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';
import { leaf, type Column } from './round153-driver';

interface WidthState { colId: string; width?: number }
interface WidthEvent {
  finished?: boolean;
  source?: string;
  column?: Column | null;
  columns?: Column[];
  flexColumns?: Column[] | null;
}
interface WidthApi {
  setColumnWidths(entries: Array<{ key: string; newWidth: number | string }>,
    finished?: boolean, source?: string): void;
  getColumnState(): WidthState[];
  addEventListener(name: 'columnResized', listener: (event: WidthEvent) => void): void;
}
interface WidthWindow { __api: WidthApi }

const defs = [
  leaf('a', { width: 120, minWidth: 60, maxWidth: 240 }),
  leaf('b', { width: 140, minWidth: 60, maxWidth: 240 }),
];

test.describe('M7 round-155 setColumnWidths event contract', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`forwards finished and source and suppresses inert false batches (${side})`, async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 700 });
      await setupRound105(page, side, defs, [{ id: 'r0', a: 'Alpha', b: 'Beta' }]);
      const result = await page.evaluate(async () => {
        const api = (window as unknown as WidthWindow).__api;
        const resized: Array<Record<string, unknown>> = [];
        api.addEventListener('columnResized', event => {
          resized.push({
            finished: event.finished,
            source: event.source,
            col: event.column?.getColId() ?? null,
            cols: (event.columns ?? []).map(column => column.getColId()),
            flex: event.flexColumns === null ? null : (event.flexColumns ?? []).map(column => column.getColId()),
          });
        });
        api.setColumnWidths([{ key: 'a', newWidth: 155 }], false, 'uiColumnResized');
        api.setColumnWidths([{ key: 'a', newWidth: 165 }], undefined, 'customSrc');
        api.setColumnWidths([{ key: 'a', newWidth: 20 }], false);
        api.setColumnWidths([{ key: 'a', newWidth: 20 }], true, 'rejTrue');
        api.setColumnWidths([{ key: 'a', newWidth: 165 }], false, 'sameWidthFalse');
        api.setColumnWidths([{ key: 'a', newWidth: 165 }], true, 'sameWidthTrue');
        api.setColumnWidths([
          { key: 'a', newWidth: 170 },
          { key: 'b', newWidth: 180 },
        ], false, 'batchSrc');
        api.setColumnWidths([{ key: 'b', newWidth: '190' }], true, 'strSrc');
        api.setColumnWidths([{ key: 'a', newWidth: 180 }], true, 'autosizeColumns');
        api.setColumnWidths([{ key: 'a', newWidth: 175 }], false, '');
        await new Promise(resolve => setTimeout(resolve, 80));
        return { resized, widths: api.getColumnState().map(state => [state.colId, state.width]) };
      });
      const event = (finished: boolean, source: string, col: string | null, cols: string[]) => ({
        finished, source, col, cols, flex: [],
      });
      expect(result.resized).toEqual([
        event(false, 'uiColumnResized', 'a', ['a']),
        event(true, 'customSrc', 'a', ['a']),
        event(true, 'rejTrue', 'a', ['a']),
        event(true, 'sameWidthTrue', 'a', ['a']),
        event(false, 'batchSrc', null, ['a', 'b']),
        event(true, 'strSrc', 'b', ['b']),
        event(true, 'autosizeColumns', 'a', ['a']),
        event(false, '', 'a', ['a']),
      ]);
      expect(result.widths).toEqual([['a', 175], ['b', 190]]);
    });

    test(`detects duplicate intermediate writes and rejects mixed false batches (${side})`, async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 700 });
      await setupRound105(page, side, defs, [{ id: 'r0', a: 'Alpha', b: 'Beta' }]);
      const result = await page.evaluate(async () => {
        const api = (window as unknown as WidthWindow).__api;
        const resized: Array<Record<string, unknown>> = [];
        api.addEventListener('columnResized', event => {
          resized.push({
            finished: event.finished,
            source: event.source,
            col: event.column?.getColId() ?? null,
            cols: (event.columns ?? []).map(column => column.getColId()),
            flex: event.flexColumns === null ? null : (event.flexColumns ?? []).map(column => column.getColId()),
          });
        });
        api.setColumnWidths([
          { key: 'a', newWidth: 160 }, { key: 'a', newWidth: 120 },
        ], false, 'dupBack');
        api.setColumnWidths([
          { key: 'a', newWidth: 120 }, { key: 'b', newWidth: 170 },
        ], false, 'partial');
        api.setColumnWidths([
          { key: 'a', newWidth: 150 }, { key: 'b', newWidth: 20 },
        ], false, 'mixedInvalidFalse');
        api.setColumnWidths([
          { key: 'a', newWidth: 150 }, { key: 'b', newWidth: 20 },
        ], true, 'mixedInvalidTrue');
        await new Promise(resolve => setTimeout(resolve, 80));
        return { resized, widths: api.getColumnState().map(state => [state.colId, state.width]) };
      });
      expect(result.resized).toEqual([
        { finished: false, source: 'dupBack', col: null, cols: ['a', 'a'], flex: [] },
        { finished: false, source: 'partial', col: null, cols: ['a', 'b'], flex: [] },
        { finished: true, source: 'mixedInvalidTrue', col: null, cols: ['a', 'b'], flex: [] },
      ]);
      expect(result.widths).toEqual([['a', 120], ['b', 170]]);
    });
  }
});
