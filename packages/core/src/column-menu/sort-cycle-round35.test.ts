import { describe, expect, it } from 'vitest';
import { advanceSorting } from './sort-cycle';
import type { SortColumn } from '../engine/protocol';
import type { OgLeafSeed } from './column-seed';

function column(id: string, sortingOrder: unknown): OgLeafSeed {
  return {
    id, label: id, def: undefined, hidden: false, sortable: true, movable: true,
    autoSize: true, menuButtonSuppressed: false, contextMenuSuppressed: false, sortingOrder,
  } as OgLeafSeed;
}

function click(
  current: readonly SortColumn[], id: string,
  seeds: ReadonlyMap<string, OgLeafSeed>, positions: Map<string, number>,
): SortColumn[] {
  const active = current.find(item => item.id === id);
  const rest = current.filter(item => item.id !== id);
  const next = active?.desc
    ? rest
    : [...rest, { id, desc: active !== undefined }];
  return advanceSorting(current, next, seeds, undefined, id, positions)?.sorting ?? [...current];
}

function directions(sequence: SortColumn[][]): Array<'asc' | 'desc' | null> {
  return sequence.map(items => {
    const item = items[0];
    return item ? item.desc ? 'desc' : 'asc' : null;
  });
}

describe('round 35 repeated sortingOrder slots', () => {
  it('advances equal asc slots and wraps from the final repeated slot', () => {
    const seeds = new Map([['a', column('a', ['asc', 'asc', 'desc'])]]);
    const positions = new Map<string, number>();
    let state: SortColumn[] = [];
    const sequence = [];
    for (let index = 0; index < 4; index += 1) {
      state = click(state, 'a', seeds, positions);
      sequence.push(state);
    }
    expect(directions(sequence)).toEqual(['asc', 'asc', 'desc', 'asc']);
  });

  it('does not restart a null-heavy cycle at the first null after each clear', () => {
    const seeds = new Map([
      ['b', column('b', ['asc', 'desc', 'asc'])],
      ['c', column('c', [null, null, 'desc'])],
    ]);
    const positions = new Map<string, number>();
    let b: SortColumn[] = [];
    const bSequence = [];
    for (let index = 0; index < 4; index += 1) {
      b = click(b, 'b', seeds, positions);
      bSequence.push(b);
    }
    expect(directions(bSequence)).toEqual(['asc', 'desc', 'asc', 'asc']);

    let c: SortColumn[] = [];
    const cSequence = [];
    for (let index = 0; index < 3; index += 1) {
      c = click(c, 'c', seeds, positions);
      cSequence.push(c);
    }
    expect(directions(cSequence)).toEqual([null, 'desc', null]);
  });

  it('re-anchors when the current direction no longer matches the remembered slot', () => {
    const seeds = new Map([['a', column('a', ['asc', 'asc', 'desc'])]]);
    const positions = new Map([['a', 1]]);
    const result = advanceSorting(
      [{ id: 'a', desc: true }], [], seeds, undefined, 'a', positions,
    );
    expect(result?.sorting).toEqual([{ id: 'a', desc: false }]);
    expect(positions.get('a')).toBe(0);
  });
});
