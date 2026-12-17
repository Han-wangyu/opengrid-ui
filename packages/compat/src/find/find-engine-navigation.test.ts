import { describe, expect, it, vi } from 'vitest';
import { FindEngine } from './find-engine';
import type {
  CompatFindChangedEvent,
  CompatFindNode,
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

describe('FindEngine navigation', () => {
  const rows: Row[] = [
    { id: '1', a: 'match' },
    { id: '2', a: 'plain' },
    { id: '3', b: 'match' },
  ];

  function seeded() {
    const h = harness();
    h.engine.configure({ searchValue: 'match' });
    h.engine.bindModel(model(rows));
    return h;
  }

  it('next walks every match and wraps back to the first', () => {
    const { engine } = seeded();
    const seen: number[] = [];
    engine.next();
    seen.push(engine.activeMatch?.numOverall ?? 0);
    engine.next();
    seen.push(engine.activeMatch?.numOverall ?? 0);
    expect(seen).toEqual([1, 2]);
    engine.next();
    expect(engine.activeMatch?.numOverall).toBe(1);
  });

  it('previous wraps from the first match to the last', () => {
    const { engine } = seeded();
    engine.goTo(1);
    engine.previous();
    expect(engine.activeMatch?.numOverall).toBe(2);
    engine.previous();
    expect(engine.activeMatch?.numOverall).toBe(1);
  });

  it('moves between the multiple matches inside one cell', () => {
    const h = harness();
    h.engine.configure({ searchValue: 'a' });
    h.engine.bindModel(model([{ id: '1', a: 'aaa' }]));
    h.engine.next();
    expect(h.engine.activeMatch).toMatchObject({ numInMatch: 1, numOverall: 1 });
    h.engine.next();
    expect(h.engine.activeMatch).toMatchObject({ numInMatch: 2, numOverall: 2 });
    h.engine.previous();
    expect(h.engine.activeMatch).toMatchObject({ numInMatch: 1, numOverall: 1 });
  });

  it('goTo is a no-op for the same numOverall unless forced', () => {
    const { engine, events } = seeded();
    engine.goTo(2);
    const before = events.length;
    engine.goTo(2);
    expect(events.length).toBe(before);
    engine.goTo(2, true);
    expect(events.length).toBe(before + 1);
    expect(engine.activeMatch?.numOverall).toBe(2);
  });

  it('out-of-range goTo leaves the active match untouched', () => {
    const { engine } = seeded();
    engine.goTo(2);
    engine.goTo(99);
    expect(engine.activeMatch?.numOverall).toBe(2);
  });

  it('clearActive removes only an existing active match', () => {
    const { engine, events } = seeded();
    engine.clearActive();
    expect(engine.activeMatch).toBeUndefined();
    const length = events.length;
    engine.clearActive();
    expect(events.length).toBe(length);
  });

  it('next with zero matches clears and still dispatches findChanged', () => {
    const { engine, events } = harness();
    engine.bindModel(model(rows));
    engine.next();
    expect(engine.activeMatch).toBeUndefined();
    expect(events.at(-1)).toMatchObject({ type: 'findChanged', totalMatches: 0 });
  });

  it('scrolls center rows into place but never pinned rows', () => {
    const h = harness();
    h.engine.configure({ searchValue: 'x' });
    h.engine.bindModel(model([{ id: 'c', a: 'x' }], {
      pinnedTop: [{ id: 't', a: 'x' }] as Row[],
      pinnedBottom: [{ id: 'b', a: 'x' }] as Row[],
    }));
    h.engine.goTo(1);
    expect(h.scrollToRow).not.toHaveBeenCalled();
    h.engine.goTo(2);
    expect(h.scrollToRow).toHaveBeenCalledWith(0);
    h.engine.goTo(3);
    expect(h.scrollToRow).toHaveBeenCalledTimes(1);
  });
});

describe('FindEngine parts and cell queries', () => {
  it('returns the untouched string as a single part when search is inactive', () => {
    const { engine } = harness();
    engine.bindModel(model([{ id: '1', a: 'Alpha' }]));
    const parts = engine.getParts({ value: 'Alpha', node: { data: { id: '1', a: 'Alpha' }, rowIndex: 0, rowPinned: null }, column: { colId: 'a' } });
    expect(parts).toEqual([{ value: 'Alpha' }]);
  });

  it('splits a cell into match parts and flags only the active match', () => {
    const { engine } = harness();
    engine.configure({ searchValue: 'a' });
    const row: Row = { id: '1', a: 'Banana' };
    engine.bindModel(model([row]));
    const node: CompatFindNode<Row> = { data: row, rowIndex: 0, rowPinned: null };
    engine.goTo(2);
    const parts = engine.getParts({ value: 'Banana', node, column: { colId: 'a' } });
    expect(parts).toEqual([
      { value: 'B' },
      { value: 'a', match: true, activeMatch: false },
      { value: 'n' },
      { value: 'a', match: true, activeMatch: true },
      { value: 'n' },
      { value: 'a', match: true, activeMatch: false },
    ]);
  });

  it('keeps original casing on highlighted slices even though matching is lowercase', () => {
    const { engine } = harness();
    engine.configure({ searchValue: 'ada' });
    const row: Row = { id: '1', a: 'Ada Lovelace' };
    engine.bindModel(model([row]));
    const parts = engine.getParts({
      value: 'Ada Lovelace',
      node: { data: row, rowIndex: 0, rowPinned: null },
      column: { colId: 'a' },
    });
    expect(parts[0]).toEqual({ value: 'Ada', match: true, activeMatch: false });
    expect(parts[1]).toEqual({ value: ' Lovelace' });
  });

  it('offsets the active flag with precedingNumMatches', () => {
    const { engine } = harness();
    engine.configure({ searchValue: 'a' });
    const row: Row = { id: '1', a: 'aaa' };
    engine.bindModel(model([row]));
    engine.goTo(2);
    const parts = engine.getParts({
      value: 'aa',
      node: { data: row, rowIndex: 0, rowPinned: null },
      column: { colId: 'a' },
      precedingNumMatches: 1,
    });
    expect(parts.filter((part) => part.activeMatch)).toHaveLength(1);
    expect(parts.find((part) => part.activeMatch)?.value).toBe('a');
  });

  it('preserves pinned-top and pinned-bottom active matches across a refresh', () => {
    const h = harness();
    h.engine.configure({ searchValue: 'x' });
    const top: Row = { id: 't', a: 'x' };
    const center: Row = { id: 'c', a: 'x' };
    const bottom: Row = { id: 'b', a: 'x' };
    const rebuilt = () => model([...[center]], { pinnedTop: [...[top]], pinnedBottom: [...[bottom]] });
    h.engine.bindModel(rebuilt());
    h.engine.goTo(1);
    h.engine.bindModel(rebuilt());
    expect(h.engine.activeMatch?.node.rowPinned).toBe('top');
    h.engine.goTo(3);
    h.engine.bindModel(rebuilt());
    expect(h.engine.activeMatch?.node.rowPinned).toBe('bottom');
  });

  it('drops a preserved match when its column disappeared from the model', () => {
    const { engine } = harness();
    engine.configure({ searchValue: 'x' });
    const row: Row = { id: '1', a: 'x', b: 'x' };
    engine.bindModel(model([row]));
    engine.goTo(1);
    engine.bindModel({
      columns: [{ colId: 'c', getText: (item: Row) => item.a }],
      center: [row],
      pinnedTop: [],
      pinnedBottom: [],
    });
    expect(engine.activeMatch).toBeUndefined();
  });

  it('moves to the adjacent column cell inside the same row, then back', () => {
    const h = harness();
    h.engine.configure({ searchValue: 'x' });
    h.engine.bindModel(model([{ id: '1', a: 'x', b: 'x' }]));
    h.engine.next();
    expect(h.engine.activeMatch).toMatchObject({ column: { colId: 'a' }, numInMatch: 1, numOverall: 1 });
    h.engine.next();
    expect(h.engine.activeMatch).toMatchObject({ column: { colId: 'b' }, numInMatch: 1, numOverall: 2 });
    h.engine.previous();
    expect(h.engine.activeMatch).toMatchObject({ column: { colId: 'a' }, numInMatch: 1 });
  });

  it('walks next across containers into pinned bottom and wraps backwards to top', () => {
    const h = harness();
    h.engine.configure({ searchValue: 'x' });
    h.engine.bindModel(model([{ id: 'c', a: 'x' }], {
      pinnedTop: [{ id: 't', a: 'x' }] as Row[],
      pinnedBottom: [{ id: 'b', a: 'x' }] as Row[],
    }));
    h.engine.goTo(2);
    h.engine.next();
    expect(h.engine.activeMatch?.node.rowPinned).toBe('bottom');
    h.engine.previous();
    expect(h.engine.activeMatch?.node.rowPinned).toBe(null);
    h.engine.previous();
    expect(h.engine.activeMatch?.node.rowPinned).toBe('top');
  });

  it('answers getNumMatches and isMatch from the container maps', () => {
    const { engine } = harness();
    engine.configure({ searchValue: 'a' });
    const row: Row = { id: '1', a: 'aaa', b: 'none' };
    engine.bindModel(model([row, { id: '2', b: 'a' }]));
    const node: CompatFindNode<Row> = { data: row, rowIndex: 0, rowPinned: null };
    expect(engine.getNumMatches({ node, column: { colId: 'a' } })).toBe(3);
    expect(engine.getNumMatches({ node, column: { colId: 'b' } })).toBe(0);
    expect(engine.isMatch({ node, column: { colId: 'a' } })).toBe(true);
    expect(engine.isMatch({ node: { data: row, rowIndex: 0, rowPinned: 'top' }, column: { colId: 'a' } })).toBe(false);
  });
});
