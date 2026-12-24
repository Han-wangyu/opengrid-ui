import { expect, test } from '@playwright/test';
import { setupRound105 } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';
import { leaf } from './round153-driver';

interface Column { getColId(): string }
interface ProviderParams {
  api: unknown;
  column: Column;
  columnGroup: unknown;
  colDef?: unknown;
  context: unknown;
  defaultItems: unknown;
  source?: unknown;
}
interface ProviderObservation {
  keys: string[];
  col: string;
  columnGroup: unknown;
  hasColDef: boolean;
  hasApi: boolean;
  hasDefaultItems: boolean;
  source: unknown;
  context: unknown;
}
interface MoveEvent {
  toIndex?: unknown;
  source?: string;
  finished?: boolean;
}
interface ObservedMove {
  hasToIndex: boolean;
  toIndex: unknown;
  source: unknown;
  finished: unknown;
}
interface MoveResult {
  name: string;
  order: string[];
  events: ObservedMove[];
}
interface MenuApi {
  updateGridOptions(options: Record<string, unknown>): void;
  showColumnMenu(id: string): void;
  resetColumnState(): void;
  moveColumns(keys: string[], target: unknown): void;
  moveColumnByIndex(from: number, target: unknown): void;
  getColumnState(): Array<{ colId: string }>;
  addEventListener(name: 'columnMoved', listener: (event: MoveEvent) => void): void;
}
interface MenuWindow extends Window {
  __api: MenuApi;
  __providerCalls: ProviderObservation[];
  __moves: MoveEvent[];
}

const rows = [{ id: 'r0', a: 'Alpha', b: 'Beta', c: 'Gamma', d: 'Delta' }];
const providers = ['defColumn', 'gridColumn', 'defMain', 'gridMain'] as const;
const moveCases: Array<{
  name: string; mode: 'columns' | 'index'; from?: number; target: unknown;
  order: string[]; raw?: unknown; events?: number;
}> = [
  { name: 'undef', mode: 'columns', target: undefined, order: ['c', 'a', 'b', 'd'], raw: 'undefined' },
  { name: 'null', mode: 'columns', target: null, order: ['c', 'a', 'b', 'd'], raw: null },
  { name: 'str1', mode: 'columns', target: '1', order: ['a', 'c', 'b', 'd'], raw: '1' },
  { name: 'strNeg1', mode: 'columns', target: '-1', order: ['a', 'b', 'c', 'd'], raw: '-1' },
  { name: 'str99', mode: 'columns', target: '99', order: ['a', 'b', 'c', 'd'], events: 0 },
  { name: 'true', mode: 'columns', target: true, order: ['a', 'c', 'b', 'd'], raw: true },
  { name: 'false', mode: 'columns', target: false, order: ['c', 'a', 'b', 'd'], raw: false },
  { name: 'abc', mode: 'columns', target: 'abc', order: ['c', 'a', 'b', 'd'], raw: 'abc' },
  { name: 'indexStr0', mode: 'index', from: 2, target: '0', order: ['c', 'a', 'b', 'd'], raw: '0' },
  { name: 'index99', mode: 'index', from: 2, target: '99', order: ['a', 'b', 'c', 'd'], events: 0 },
  { name: 'indexUndef', mode: 'index', from: 2, target: undefined, order: ['c', 'a', 'b', 'd'], raw: 'undefined' },
];

test.describe('M7 round-158 provider params and raw move targets', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const provider of providers) {
      test(`shapes ${provider} callback params (${side})`, async ({ page }) => {
        await page.setViewportSize({ width: 1400, height: 700 });
        await setupRound105(page, side, [leaf('a')], rows);
        const result = await page.evaluate(async kind => {
          const w = window as unknown as MenuWindow;
          const api = w.__api;
          w.__providerCalls = [];
          const capture = (p: ProviderParams) => {
            w.__providerCalls.push({
              keys: Object.keys(p).sort(),
              col: p.column.getColId(),
              columnGroup: p.columnGroup,
              hasColDef: 'colDef' in p,
              hasApi: Boolean(p.api),
              hasDefaultItems: Array.isArray(p.defaultItems),
              source: 'source' in p ? p.source : 'ABSENT',
              context: p.context,
            });
            return [];
          };
          api.updateGridOptions({ context: { ctx: 1 } });
          if (kind === 'defColumn') {
            api.updateGridOptions({ columnDefs: [{ colId: 'a', field: 'a', columnMenuItems: capture }] });
          } else if (kind === 'gridColumn') {
            api.updateGridOptions({ getColumnMenuItems: capture });
          } else if (kind === 'defMain') {
            api.updateGridOptions({
              getColumnMenuItems: undefined,
              columnDefs: [{ colId: 'a', field: 'a', mainMenuItems: capture }],
            });
          } else {
            api.updateGridOptions({ getColumnMenuItems: undefined, getMainMenuItems: capture });
          }
          await new Promise(resolve => setTimeout(resolve, 100));
          api.showColumnMenu('a');
          await new Promise(resolve => setTimeout(resolve, 140));
          return w.__providerCalls[0];
        }, provider);
        const columnProvider = provider === 'defColumn' || provider === 'gridColumn';
        expect(result).toEqual({
          keys: [
            'api', 'column', 'columnGroup', 'context', 'defaultItems',
            ...(columnProvider ? ['source'] : []),
          ].sort(),
          col: 'a',
          columnGroup: null,
          hasColDef: false,
          hasApi: true,
          hasDefaultItems: true,
          source: columnProvider ? 'columnMenu' : 'ABSENT',
          context: { ctx: 1 },
        });
      });
    }

    test(`preserves non-number move targets and raw event values (${side})`, async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 700 });
      await setupRound105(page, side, ['a', 'b', 'c', 'd'].map(id => leaf(id)), rows);
      const results = await page.evaluate(async cases => {
        const w = window as unknown as MenuWindow;
        const api = w.__api;
        w.__moves = [];
        api.addEventListener('columnMoved', event => w.__moves.push(event));
        await new Promise(resolve => setTimeout(resolve, 100));
        const output: MoveResult[] = [];
        for (const testCase of cases) {
          api.resetColumnState();
          await new Promise(resolve => setTimeout(resolve, 35));
          w.__moves.length = 0;
          if (testCase.mode === 'index') {
            api.moveColumnByIndex(testCase.from, testCase.target);
          } else {
            api.moveColumns(['c'], testCase.target);
          }
          await new Promise(resolve => setTimeout(resolve, 35));
          output.push({
            name: testCase.name,
            order: api.getColumnState().map(entry => entry.colId),
            events: w.__moves.map(event => ({
              hasToIndex: Object.hasOwn(event, 'toIndex'),
              toIndex: event.toIndex === undefined ? 'undefined' : event.toIndex,
              source: event.source,
              finished: event.finished,
            })),
          });
        }
        return output;
      }, moveCases);
      expect(results).toHaveLength(moveCases.length);
      for (let index = 0; index < moveCases.length; index++) {
        const expected = moveCases[index]!;
        const eventCount = 'events' in expected ? expected.events : 1;
        expect(results[index]!.name).toBe(expected.name);
        expect(results[index]!.order).toEqual(expected.order);
        expect(results[index]!.events).toHaveLength(eventCount);
        if (eventCount) {
          expect(results[index]!.events[0]).toEqual({
            hasToIndex: true,
            toIndex: expected.raw,
            source: 'api',
            finished: true,
          });
        }
      }
    });
  }
});
