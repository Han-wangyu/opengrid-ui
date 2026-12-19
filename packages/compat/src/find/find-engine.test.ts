import { describe, expect, it, vi } from 'vitest';
import { countMatches } from '@opengrid-ui/core';
import { FindEngine } from './find-engine';
import type {
  CompatFindChangedEvent,
  CompatFindOptions,
  FindModel,
} from './find-types';
import type { CompatRow } from '../types';

interface Row extends CompatRow {
  id: string;
  a?: string;
  b?: string;
}

function fieldColumn(colId: 'a' | 'b') {
  return { colId, getText: (row: Row) => row[colId] };
}

function model(rows: Row[], extra: Partial<FindModel<Row>> = {}): FindModel<Row> {
  return {
    columns: [fieldColumn('a'), fieldColumn('b')],
    center: rows,
    pinnedTop: [],
    pinnedBottom: [],
    ...extra,
  };
}

function harness() {
  const events: CompatFindChangedEvent<Row>[] = [];
  const scrollToRow = vi.fn();
  const engine = new FindEngine<Row>({
    emit: (event) => events.push(event),
    scrollToRow,
  });
  return { engine, events, scrollToRow };
}

// commit() is the single entry point mirroring FindService.applyOptions
// reactions: fired.searchValue and fired.options carry explicit change flags.
function setSearch(engine: FindEngine, value: string): void {
  engine.commit(null, { findSearchValue: value }, { search: true, options: false });
}

function setFindOptions(engine: FindEngine, findOptions: CompatFindOptions): void {
  engine.commit(null, { findOptions }, { search: false, options: true });
}

describe('countMatches', () => {
  const lower = (value: string | null | undefined) => value?.toLocaleLowerCase();
  const identity = (value: string | null | undefined) => value ?? undefined;

  it('counts overlapping indexOf occurrences after case formatting', () => {
    // The upstream walk advances index by one, not by needle length, so
    // overlaps count: 'aaaa' contains 'aa' at positions 0, 1 and 2.
    expect(countMatches('aa', lower, 'aaaa')).toBe(3);
    expect(countMatches('aa', lower, 'aaa')).toBe(2);
    expect(countMatches('a', lower, 'banana')).toBe(3);
  });

  it('formats the needle side via the provided caseFormat', () => {
    expect(countMatches('ada', lower, 'Ada Lovelace')).toBe(1);
    expect(countMatches('Ada', identity, 'Ada Lovelace')).toBe(1);
    expect(countMatches('ada', identity, 'Ada Lovelace')).toBe(0);
  });

  it('returns zero for missing or non-string values', () => {
    expect(countMatches('x', lower, null)).toBe(0);
    expect(countMatches('x', lower, undefined)).toBe(0);
    expect(countMatches('x', lower, 123)).toBe(0);
    expect(countMatches('x', lower, {})).toBe(0);
  });

  it('stringifies value-bearing objects before matching', () => {
    expect(countMatches('42', lower, 42)).toBe(1);
    expect(countMatches('item', lower, { toString: () => 'item-7' })).toBe(1);
  });
});

describe('FindEngine search lifecycle', () => {
  it('stays inactive with zero matches and no event for an initially empty search', () => {
    const { engine, events } = harness();
    engine.configure({});
    engine.bindModel(model([{ id: '1', a: 'Alpha' }]));
    expect(engine.isActive).toBe(false);
    expect(engine.totalMatches).toBe(0);
    expect(events).toHaveLength(0);
  });

  it('trims and lowercases the provided search value before counting', () => {
    const { engine, events } = harness();
    engine.configure({ searchValue: '  AL  ' });
    engine.bindModel(model([
      { id: '1', a: 'Alpha', b: 'beta' },
      { id: '2', a: 'Baltic', b: 'pal' },
    ]));
    // 'al' lands in Alpha, Baltic and pal: one occurrence each.
    expect(engine.totalMatches).toBe(3);
    expect(engine.searchValue).toBe('al');
    expect(events[0]?.findSearchValue).toBe('al');
  });

  it('emits on the active-to-inactive transition but not while already inactive', () => {
    const { engine, events } = harness();
    engine.bindModel(model([{ id: '1', a: 'Alpha' }]));
    setSearch(engine, 'alpha');
    // The inactive initial bind stays silent; the search activation fires once.
    expect(events).toHaveLength(1);
    setSearch(engine, '   ');
    expect(engine.isActive).toBe(false);
    expect(engine.totalMatches).toBe(0);
    expect(events).toHaveLength(2);
    expect(events[1]?.findSearchValue).toBe('');
    setSearch(engine, '');
    expect(events).toHaveLength(2);
  });

  it('honors caseSensitive with an identity case format', () => {
    const { engine } = harness();
    engine.configure({ searchValue: 'alpha', findOptions: { caseSensitive: true } });
    engine.bindModel(model([{ id: '1', a: 'Alpha' }, { id: '2', a: 'alpha' }]));
    expect(engine.totalMatches).toBe(1);
    setFindOptions(engine, {});
    expect(engine.totalMatches).toBe(2);
  });

  it('accepts currentPageOnly and searchDetail without changing client-side counts', () => {
    const { engine } = harness();
    engine.configure({ searchValue: 'a', findOptions: { currentPageOnly: true, searchDetail: true } });
    engine.bindModel(model([{ id: '1', a: 'Alpha' }, { id: '2', a: 'beta' }]));
    // 'alpha' contains two a's, 'beta' one; pagination arrives in M9.
    expect(engine.totalMatches).toBe(3);
  });
});

describe('FindEngine match numbering', () => {
  const rows: Row[] = [
    { id: '1', a: 'aa', b: 'bb' },
    { id: '2', a: 'a a', b: 'none' },
  ];

  it('numbers matches across columns then rows, with per-cell numInMatch', () => {
    const { engine } = harness();
    engine.configure({ searchValue: 'a' });
    engine.bindModel(model(rows));
    expect(engine.totalMatches).toBe(4);
    engine.goTo(1);
    expect(engine.activeMatch).toMatchObject({ numInMatch: 1, numOverall: 1, column: { colId: 'a' } });
    expect(engine.activeMatch?.node).toMatchObject({ rowIndex: 0, rowPinned: null, data: rows[0] });
    engine.goTo(2);
    expect(engine.activeMatch).toMatchObject({ numInMatch: 2, numOverall: 2, column: { colId: 'a' } });
    engine.goTo(3);
    expect(engine.activeMatch).toMatchObject({ numInMatch: 1, numOverall: 3, column: { colId: 'a' } });
    expect(engine.activeMatch?.node.rowIndex).toBe(1);
    engine.goTo(4);
    expect(engine.activeMatch).toMatchObject({ numInMatch: 2, numOverall: 4 });
  });

  it('orders containers top -> center -> bottom', () => {
    const { engine } = harness();
    engine.configure({ searchValue: 'x' });
    const top: Row[] = [{ id: 't1', a: 'x' }];
    const center: Row[] = [{ id: 'c1', a: 'x' }, { id: 'c2', b: 'x' }];
    const bottom: Row[] = [{ id: 'b1', a: 'x' }];
    engine.bindModel(model(center, { pinnedTop: top, pinnedBottom: bottom }));
    expect(engine.totalMatches).toBe(4);
    const sequence: Array<[string, string | null | undefined, number]> = [];
    for (let num = 1; num <= 4; num += 1) {
      engine.goTo(num);
      const match = engine.activeMatch;
      sequence.push([match?.node.data.id ?? '', match?.node.rowPinned, match?.numOverall ?? 0]);
    }
    expect(sequence).toEqual([
      ['t1', 'top', 1],
      ['c1', null, 2],
      ['c2', null, 3],
      ['b1', 'bottom', 4],
    ]);
  });

  it('skips cells whose getFindText returns null', () => {
    const { engine } = harness();
    engine.configure({ searchValue: 'x' });
    engine.bindModel({
      columns: [
        { colId: 'a', getText: (row: Row) => row.a },
        { colId: 'b', getText: () => null },
      ],
      center: [{ id: '1', a: 'x', b: 'x' }] as Row[],
      pinnedTop: [],
      pinnedBottom: [],
    });
    expect(engine.totalMatches).toBe(1);
  });
});

describe('FindEngine refresh semantics', () => {
  it('preserves the active match on a same-search refresh when still valid', () => {
    const { engine } = harness();
    const rowsValue: Row[] = [{ id: '1', a: 'match' }, { id: '2', a: 'match' }];
    engine.configure({ searchValue: 'match' });
    engine.bindModel(model(rowsValue));
    engine.goTo(2);
    // Re-bind with new array identities but identical shape simulates a model
    // update; the engine stores by row identity, so reuse the same row objects.
    engine.bindModel(model([...rowsValue]));
    expect(engine.activeMatch?.numOverall).toBe(2);
    expect(engine.activeMatch?.node.data).toBe(rowsValue[1]);
  });

  it('drops the active match when its cell loses the occurrence', () => {
    const { engine } = harness();
    const row: Row = { id: '1', a: 'match' };
    engine.configure({ searchValue: 'match' });
    engine.bindModel(model([row]));
    engine.next();
    expect(engine.activeMatch).toBeDefined();
    const updated: Row = { id: '1', a: 'gone' };
    engine.bindModel(model([updated]));
    expect(engine.activeMatch).toBeUndefined();
  });

  it('changing the search value wipes the active match', () => {
    const { engine } = harness();
    engine.configure({ searchValue: 'match' });
    engine.bindModel(model([{ id: '1', a: 'match match' }]));
    engine.next();
    setSearch(engine, 'match');
    expect(engine.activeMatch).toBeUndefined();
  });

  it('recomputes numOverall while preserving numInMatch after earlier rows change', () => {
    const { engine } = harness();
    const second: Row = { id: '2', a: 'match' };
    engine.configure({ searchValue: 'match' });
    engine.bindModel(model([{ id: '1', a: 'x' }, second]));
    engine.goTo(1);
    expect(engine.activeMatch?.numOverall).toBe(1);
    engine.bindModel(model([{ id: '0', a: 'match' }, second]));
    expect(engine.activeMatch?.numInMatch).toBe(1);
    expect(engine.activeMatch?.numOverall).toBe(2);
  });
});

describe('FindEngine repeated row identity', () => {
  it('keeps next/previous bounded by totalMatches when one row object repeats', () => {
    const duplicated: Row = { id: '1', a: 'alpha' };
    const { engine } = harness();
    engine.configure({ searchValue: 'alpha' });
    engine.bindModel(model([duplicated, duplicated]));
    // The facade has one node per row object identity, so the repetition
    // counts once and navigation can never outrun totalMatches.
    expect(engine.totalMatches).toBe(1);
    for (let step = 0; step < 5; step += 1) {
      engine.next();
      expect(engine.activeMatch?.numOverall).toBe(1);
      expect(engine.activeMatch?.numOverall).toBeLessThanOrEqual(engine.totalMatches);
    }
    for (let step = 0; step < 5; step += 1) {
      engine.previous();
      expect(engine.activeMatch?.numOverall).toBe(1);
      expect(engine.activeMatch?.numOverall).toBeLessThanOrEqual(engine.totalMatches);
    }
  });

  it('anchors the repeated object match and node index at the first occurrence', () => {
    const duplicated: Row = { id: 'dup', a: 'alpha' };
    const other: Row = { id: 'other', a: 'none' };
    const { engine } = harness();
    engine.configure({ searchValue: 'alpha' });
    engine.bindModel(model([duplicated, other, duplicated]));
    expect(engine.totalMatches).toBe(1);
    engine.goTo(1);
    // Counting (first occurrence) and the row index must agree: scrolling and
    // resolveNode both target index 0, never the later repeat at index 2.
    expect(engine.activeMatch?.node.rowIndex).toBe(0);
    expect(engine.resolveNode(duplicated)).toEqual({
      data: duplicated,
      rowIndex: 0,
      rowPinned: null,
    });
  });
});

describe('FindEngine subscriptions and identity', () => {
  it('notifies subscribers and returns a stable version snapshot', () => {
    const { engine } = harness();
    const listener = vi.fn();
    const unsubscribe = engine.subscribe(listener);
    engine.bindModel(model([{ id: '1', a: 'Alpha' }]));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(engine.getVersion()).toBe(1);
    unsubscribe();
    setSearch(engine, 'alpha');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('hands back a stable column token per colId', () => {
    const { engine } = harness();
    engine.bindModel(model([{ id: '1', a: 'Alpha' }]));
    expect(engine.tokenFor('a')).toBe(engine.tokenFor('a'));
    expect(engine.tokenFor('a').colId).toBe('a');
  });

  it('resolves a row object to its container node', () => {
    const { engine } = harness();
    const top: Row = { id: 't', a: 'x' };
    const center: Row = { id: 'c', a: 'x' };
    const bottom: Row = { id: 'b', a: 'x' };
    engine.configure({ searchValue: 'x' });
    engine.bindModel(model([center], { pinnedTop: [top], pinnedBottom: [bottom] }));
    expect(engine.resolveNode(top)).toEqual({ data: top, rowIndex: 0, rowPinned: 'top' });
    expect(engine.resolveNode(center)).toEqual({ data: center, rowIndex: 0, rowPinned: null });
    expect(engine.resolveNode(bottom)).toEqual({ data: bottom, rowIndex: 0, rowPinned: 'bottom' });
    expect(engine.resolveNode({ id: 'unknown' })).toBeNull();
  });
});
