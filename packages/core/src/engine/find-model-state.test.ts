import { describe, expect, it } from 'vitest';
import { FindModelState } from './find-model-state';
import type { FindTextModel } from './find-text';

interface Row {
  id: string;
  a?: string;
}

function fieldModel(rows: Row[]): FindTextModel<Row> {
  return {
    columns: [{ colId: 'a', getText: (row: Row) => row.a }],
    center: rows,
    pinnedTop: [],
    pinnedBottom: [],
  };
}

describe('FindModelState direct contract', () => {
  it('reports bound-once and swap identity decisions, then force-rebinds', () => {
    const state = new FindModelState<Row>();
    const first = fieldModel([{ id: '1', a: 'x' }]);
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
    const first = fieldModel(rows);
    state.swap(first, false);
    state.restore(null);
    expect(state.model).toBeNull();
    expect(state.hasBoundOnce).toBe(false);
    expect(state.resolveNode(rows[0] as Row)).toBeNull();
    state.swap(fieldModel([{ id: '2', a: 'y' }]), false);
    state.restore(first);
    expect(state.model).toBe(first);
    expect(state.hasBoundOnce).toBe(true);
    expect(state.resolveNode(rows[0] as Row)).toEqual({ data: rows[0], rowIndex: 0, rowPinned: null });
  });

  it('clear() drops the model and all derived maps', () => {
    const state = new FindModelState<Row>();
    const row: Row = { id: '1', a: 'x' };
    state.swap(fieldModel([row]), false);
    state.clear();
    expect(state.model).toBeNull();
    expect(state.hasBoundOnce).toBe(false);
    expect(state.resolveNode(row)).toBeNull();
    expect(state.tokenFor('a').colId).toBe('a');
  });

  it('a swap that throws while building indexes leaves every prior field untouched', () => {
    const state = new FindModelState<Row>();
    const goodRow: Row = { id: '1', a: 'x' };
    const good: FindTextModel<Row> = {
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
    } as FindTextModel<Row>;
    expect(() => state.swap(bad, true)).toThrow(TypeError);
    // Strong exception safety: model, tokens, indexes and the bound flag all
    // stay on the last good commit, so the engine never observes a half swap.
    expect(state.model).toBe(good);
    expect(state.hasBoundOnce).toBe(true);
    expect(state.tokenFor('a')).toBe(priorToken);
    expect(state.resolveNode(goodRow)).toEqual({ data: goodRow, rowIndex: 0, rowPinned: null });
  });
});
