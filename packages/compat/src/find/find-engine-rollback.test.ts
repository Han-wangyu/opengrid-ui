import { describe, expect, it, vi } from 'vitest';
import { FindEngine } from './find-engine';
import { FindModelState } from './find-engine-model';
import type {
  CompatFindChangedEvent,
  FindModel,
} from './find-types';
import type { CompatRow } from '../types';

interface Row extends CompatRow {
  id: string;
  a?: string;
}

function fieldModel(rows: Row[], extra: Partial<FindModel<Row>> = {}): FindModel<Row> {
  return {
    columns: [{ colId: 'a', getText: (row: Row) => row.a }],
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

describe('FindEngine commit rollback — sequence A: throwing search write', () => {
  it('restores the pending search so a later refresh() recomputes the old value', () => {
    const { engine, events } = harness();
    engine.configure({ searchValue: 'alpha' });
    engine.bindModel(fieldModel([{ id: '1', a: 'alpha' }]));
    const version = engine.getVersion();
    const baseline = events.length;
    // Non-string values reach String.prototype.trim only inside refresh();
    // pre-rollback this poisoned providedSearchValue permanently, so every
    // later findRefresh() threw the same TypeError.
    expect(() => engine.commit(
      null,
      { findSearchValue: 123 as unknown as string },
      { search: true, options: false },
    )).toThrow(TypeError);
    expect(engine.searchValue).toBe('alpha');
    expect(engine.totalMatches).toBe(1);
    expect(engine.getVersion()).toBe(version);
    expect(events).toHaveLength(baseline);
    // findRefresh() at the engine boundary: the restored pending value works.
    expect(() => engine.refresh(true)).not.toThrow();
    expect(engine.searchValue).toBe('alpha');
    expect(engine.totalMatches).toBe(1);
    // A healthy write afterwards still lands normally.
    engine.commit(
      null,
      { findSearchValue: 'beta' },
      { search: true, options: false },
    );
    expect(engine.searchValue).toBe('beta');
    expect(engine.totalMatches).toBe(0);
  });

  it('rolls findOptions back with the search when a batched commit throws during counting', () => {
    const { engine } = harness();
    const rows: Row[] = [{ id: '1', a: 'Alpha' }];
    engine.configure({});
    engine.bindModel({
      columns: [{ colId: 'a', getText: () => { throw new Error('boom'); } }],
      center: rows,
      pinnedTop: [],
      pinnedBottom: [],
    });
    expect(() => engine.commit(
      null,
      { findSearchValue: 'alpha', findOptions: { caseSensitive: true } },
      { search: true, options: true },
    )).toThrow('boom');
    // Retry with a healthy model and the same needle: had the case-sensitive
    // option survived rollback, 'Alpha' would not match 'alpha'.
    engine.commit(
      fieldModel(rows),
      { findSearchValue: 'alpha' },
      { search: true, options: false, model: true },
    );
    expect(engine.searchValue).toBe('alpha');
    expect(engine.totalMatches).toBe(1);
  });
});

describe('FindEngine commit rollback — sequence C: batched model and search throw', () => {
  it('restores the bound model, row indexes and active match before rethrowing', () => {
    const { engine, events } = harness();
    engine.configure({ searchValue: 'alpha' });
    const oldRows: Row[] = [{ id: '1', a: 'alpha' }, { id: '2', a: 'alpha' }];
    engine.bindModel(fieldModel(oldRows));
    engine.goTo(2);
    const baseline = events.length;
    const newRows: Row[] = [{ id: '9', a: 'alpha' }];
    const throwing: FindModel<Row> = {
      columns: [{ colId: 'a', getText: () => { throw new Error('boom'); } }],
      center: newRows,
      pinnedTop: [],
      pinnedBottom: [],
    };
    expect(() => engine.commit(
      throwing,
      { findSearchValue: 'alpha' },
      { search: true, options: false, model: true },
    )).toThrow('boom');
    // The swapped-in model is fully undone: old rows resolve at their old
    // indexes while rows that only existed in the failed model never resolve.
    expect(engine.resolveNode(oldRows[0] as Row)).toEqual({ data: oldRows[0], rowIndex: 0, rowPinned: null });
    expect(engine.resolveNode(oldRows[1] as Row)).toEqual({ data: oldRows[1], rowIndex: 1, rowPinned: null });
    expect(engine.resolveNode(newRows[0] as Row)).toBeNull();
    expect(engine.totalMatches).toBe(2);
    expect(engine.activeMatch?.numOverall).toBe(2);
    expect(engine.searchValue).toBe('alpha');
    expect(events).toHaveLength(baseline);
    // findRefresh() after the failed batch recomputes the restored model.
    engine.refresh(true);
    expect(engine.totalMatches).toBe(2);
    expect(engine.resolveNode(oldRows[1] as Row)?.rowIndex).toBe(1);
    // The same logical write retries cleanly with a healthy model.
    engine.commit(
      fieldModel(newRows),
      {},
      { search: false, options: false, model: true },
    );
    expect(engine.totalMatches).toBe(1);
    expect(engine.resolveNode(newRows[0] as Row)).toEqual({ data: newRows[0], rowIndex: 0, rowPinned: null });
    expect(engine.resolveNode(oldRows[0] as Row)).toBeNull();
  });

  it('keeps next/goTo navigation working on the model restored after a failed batch', () => {
    const { engine } = harness();
    engine.configure({ searchValue: 'alpha' });
    const oldRows: Row[] = [{ id: '1', a: 'alpha' }, { id: '2', a: 'alpha' }];
    engine.bindModel(fieldModel(oldRows));
    const failed: FindModel<Row> = {
      columns: [{ colId: 'a', getText: () => { throw new Error('boom'); } }],
      center: [{ id: '9', a: 'alpha' }],
      pinnedTop: [],
      pinnedBottom: [],
    };
    expect(() => engine.commit(
      failed,
      { findSearchValue: 'alpha' },
      { search: true, options: false, model: true },
    )).toThrow('boom');
    // Restored column tokens and row indexes still back a full navigation walk.
    engine.goTo(1);
    expect(engine.activeMatch?.numOverall).toBe(1);
    engine.next();
    expect(engine.activeMatch?.numOverall).toBe(2);
    engine.previous();
    expect(engine.activeMatch?.numOverall).toBe(1);
    engine.goTo(2, true);
    expect(engine.activeMatch?.node.rowIndex).toBe(1);
  });
});

describe('FindModelState direct contract', () => {
  function stateModel(rows: Row[]): FindModel<Row> {
    return fieldModel(rows);
  }

  it('reports bound-once and swap identity decisions, then force-rebinds', () => {
    const state = new FindModelState<Row>();
    const first = stateModel([{ id: '1', a: 'x' }]);
    expect(state.hasBoundOnce).toBe(false);
    expect(state.swap(first, false)).toBe(true);
    expect(state.hasBoundOnce).toBe(true);
    expect(state.swap(first, false)).toBe(false);
    expect(state.swap(first, true)).toBe(true);
  });

  it('keeps first-wins column tokens and per-container row indexes', () => {
    const state = new FindModelState<Row>();
    const top: Row = { id: 't', a: 'x' };
    const center: Row = { id: 'c', a: 'x' };
    const bottom: Row = { id: 'b', a: 'x' };
    state.swap({
      columns: [{ colId: 'a', getText: (row: Row) => row.a }],
      center: [center],
      pinnedTop: [top],
      pinnedBottom: [bottom],
    }, false);
    expect(state.tokenFor('a')).toBe(state.tokenFor('a'));
    expect(state.resolveNode(center)).toEqual({ data: center, rowIndex: 0, rowPinned: null });
    expect(state.resolveNode(top)).toEqual({ data: top, rowIndex: 0, rowPinned: 'top' });
    expect(state.resolveNode(bottom)).toEqual({ data: bottom, rowIndex: 0, rowPinned: 'bottom' });
    expect(state.resolveNode({ id: 'gone' })).toBeNull();
  });

  it('restore(null) clears every reference and a model restore rebuilds derived state', () => {
    const state = new FindModelState<Row>();
    const rows: Row[] = [{ id: '1', a: 'x' }];
    const first = stateModel(rows);
    state.swap(first, false);
    state.restore(null);
    expect(state.model).toBeNull();
    expect(state.hasBoundOnce).toBe(false);
    expect(state.resolveNode(rows[0] as Row)).toBeNull();
    state.swap(stateModel([{ id: '2', a: 'y' }]), false);
    state.restore(first);
    expect(state.model).toBe(first);
    expect(state.hasBoundOnce).toBe(true);
    expect(state.resolveNode(rows[0] as Row)).toEqual({ data: rows[0], rowIndex: 0, rowPinned: null });
  });

  it('clear() drops the model and all derived maps', () => {
    const state = new FindModelState<Row>();
    const row: Row = { id: '1', a: 'x' };
    state.swap(stateModel([row]), false);
    state.clear();
    expect(state.model).toBeNull();
    expect(state.hasBoundOnce).toBe(false);
    expect(state.resolveNode(row)).toBeNull();
    expect(state.tokenFor('a').colId).toBe('a');
  });

  it('a swap that throws while building indexes leaves every prior field untouched', () => {
    const state = new FindModelState<Row>();
    const goodRow: Row = { id: '1', a: 'x' };
    const good: FindModel<Row> = {
      columns: [{ colId: 'a', getText: (row: Row) => row.a }],
      center: [goodRow],
      pinnedTop: [],
      pinnedBottom: [],
    };
    state.swap(good, false);
    const priorToken = state.tokenFor('a');
    const bad = {
      columns: [{ colId: 'b', getText: (row: Row) => row.a }],
      center: [],
      pinnedTop: {} as unknown as Row[],
      pinnedBottom: [],
    } as FindModel<Row>;
    expect(() => state.swap(bad, true)).toThrow(TypeError);
    // Strong exception safety: model, tokens, indexes and the bound flag all
    // stay on the last good commit, so the engine never observes a half swap.
    expect(state.model).toBe(good);
    expect(state.hasBoundOnce).toBe(true);
    expect(state.tokenFor('a')).toBe(priorToken);
    expect(state.resolveNode(goodRow)).toEqual({ data: goodRow, rowIndex: 0, rowPinned: null });
  });
});
