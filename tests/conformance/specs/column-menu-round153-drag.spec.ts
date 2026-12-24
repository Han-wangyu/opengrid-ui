import { expect, test } from '@playwright/test';
import { setupRound105, type ColumnDef } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';
import {
  applyState, box, drag, group, leaf, z, type Round153Window,
} from './round153-driver';

const two = (u: number, m = 260, withP = true): ColumnDef[] => [
  ...(withP ? [leaf('p')] : []),
  group('G1', leaf('m', { width: m }), leaf('u', { width: u })), leaf('b'), leaf('c'), z,
];
const three = (u2: number, withP = false, u1 = 100): ColumnDef[] => [
  ...(withP ? [leaf('p')] : []),
  group('G1', leaf('m'), leaf('u1', { width: u1 }), leaf('u2', { width: u2 })), leaf('b'), leaf('c'), z,
];

interface DragCase {
  name: string;
  defs: ColumnDef[];
  initial: string[];
  occurrence: number;
  target: string;
  ratio?: number;
  state: string[];
  index: number;
  moved: string[];
}

const cases: DragCase[] = [
  { name: 'three-fragment forward wide first target', defs: three(120, true, 260),
    initial: ['p', 'm', 'b', 'u1', 'c', 'u2', 'z'], occurrence: 0, target: 'u1', ratio: 0.5,
    state: ['m', 'u1', 'u2', 'p', 'b', 'c', 'z'], index: 0, moved: ['m', 'u1', 'u2'] },
  { name: 'three-fragment forward far last hit', defs: three(60, true, 120),
    initial: ['p', 'm', 'b', 'u1', 'c', 'u2', 'z'], occurrence: 0, target: 'u1', ratio: 0.8,
    state: ['p', 'b', 'm', 'u1', 'u2', 'c', 'z'], index: 2, moved: ['m', 'u1', 'u2'] },
  { name: 'three-fragment backward clears preceding lane', defs: three(420),
    initial: ['m', 'b', 'u1', 'c', 'u2', 'z'], occurrence: 2, target: 'u1',
    state: ['m', 'u1', 'u2', 'b', 'c', 'z'], index: 0, moved: ['m', 'u1', 'u2'] },
  { name: 'three-fragment reach 220 control', defs: three(220),
    initial: ['m', 'b', 'u1', 'c', 'u2', 'z'], occurrence: 2, target: 'u1',
    state: ['b', 'c', 'm', 'u1', 'u2', 'z'], index: 2, moved: ['m', 'u1', 'u2'] },
  { name: 'three-fragment reach 218 control', defs: three(218),
    initial: ['m', 'b', 'u1', 'c', 'u2', 'z'], occurrence: 2, target: 'u1',
    state: ['b', 'c', 'm', 'u1', 'u2', 'z'], index: 2, moved: ['m', 'u1', 'u2'] },
  { name: 'three-fragment reach 222 crosses b', defs: three(222),
    initial: ['m', 'b', 'u1', 'c', 'u2', 'z'], occurrence: 2, target: 'u1',
    state: ['b', 'm', 'u1', 'u2', 'c', 'z'], index: 1, moved: ['m', 'u1', 'u2'] },
  { name: 'three-fragment with p stops after b', defs: three(420, true),
    initial: ['p', 'm', 'b', 'u1', 'c', 'u2', 'z'], occurrence: 2, target: 'u1',
    state: ['p', 'b', 'm', 'u1', 'u2', 'c', 'z'], index: 2, moved: ['m', 'u1', 'u2'] },
  { name: 'two-fragment with p crosses b', defs: two(422),
    initial: ['p', 'm', 'b', 'c', 'u', 'z'], occurrence: 1, target: 'm',
    state: ['p', 'm', 'u', 'b', 'c', 'z'], index: 1, moved: ['m', 'u'] },
  { name: 'two-fragment without p lands before b', defs: two(420, 260, false),
    initial: ['m', 'b', 'c', 'u', 'z'], occurrence: 1, target: 'm',
    state: ['m', 'u', 'b', 'c', 'z'], index: 0, moved: ['m', 'u'] },
  { name: 'two-fragment wide reach crosses p', defs: two(620),
    initial: ['p', 'm', 'b', 'c', 'u', 'z'], occurrence: 1, target: 'm',
    state: ['m', 'u', 'p', 'b', 'c', 'z'], index: 0, moved: ['m', 'u'] },
];

test.describe('M7 round-153 same-group drag anchors', () => {
  for (const item of cases) {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      test(`${item.name} (${side})`, async ({ page }) => {
        await page.setViewportSize({ width: 1400, height: 700 });
        await setupRound105(page, side, item.defs, [{ id: 'r0' }]);
        await page.evaluate(() => {
          const windowApi = window as unknown as Round153Window;
          windowApi.__moves = [];
          windowApi.__api.addEventListener('columnMoved', event => {
            if (event.source !== 'uiColumnMoved' || event.finished === false) return;
            windowApi.__moves.push([event.toIndex ?? -1,
              event.columns?.map(column => column.getColId()) ?? []]);
          });
        });
        await page.evaluate(state => (window as unknown as Round153Window).__api
          .applyColumnState({ state, applyOrder: true }), applyState(item.initial));
        await page.waitForTimeout(420);
        await drag(page, side, await box(page, side, 'G1', true, item.occurrence),
          await box(page, side, item.target), item.ratio);
        const actual = await page.evaluate(() => {
          const windowApi = window as unknown as Round153Window;
          const state = windowApi.__api.getColumnState().map(column =>
            `${column.colId}${column.pinned ? `:${column.pinned[0]}` : ''}${column.hide ? ':H' : ''}`);
          return { state, displayed: windowApi.__api.getAllDisplayedColumns().map(column => column.getColId()),
            moves: windowApi.__moves.splice(0) };
        });
        const displayed = item.state.filter(id => !id.includes(':H')).map(id => id.split(':')[0]!);
        expect(actual).toEqual({ state: item.state, displayed, moves: [[item.index, item.moved]] });
      });
    }
  }
});
