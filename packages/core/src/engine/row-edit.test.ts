import { describe, expect, it, vi } from 'vitest';
import { RowEditSession, coerceRowEditValue } from './row-edit';
import type { RowEditColumnSpec, RowEditPlacement } from './row-edit';

const placement: RowEditPlacement = { rowId: 'r1', rowIndex: 1 };

function spec(partial: Partial<RowEditColumnSpec> & Pick<RowEditColumnSpec, 'columnId' | 'baseline'>): RowEditColumnSpec {
  return { numeric: false, ...partial };
}

const columns = [
  spec({ columnId: 'name', field: 'name', baseline: 'Ada' }),
  spec({ columnId: 'city', field: 'city', baseline: undefined }),
  spec({ columnId: 'score', field: 'score', baseline: 10, numeric: true }),
  spec({ columnId: 'upper', baseline: 'ADA' }),
];

describe('coerceRowEditValue', () => {
  it('keeps an emptied box over a missing field undefined', () => {
    expect(coerceRowEditValue('', undefined)).toBeUndefined();
  });

  it('coerces an emptied box to null over a present finite baseline', () => {
    expect(coerceRowEditValue('', 'Ada')).toBeNull();
    expect(coerceRowEditValue('', 10)).toBeNull();
    expect(coerceRowEditValue('', null)).toBeNull();
  });

  it('keeps the non-finite numeric baseline on an emptied box', () => {
    expect(coerceRowEditValue('', NaN)).toBeNaN();
    expect(coerceRowEditValue('', Infinity)).toBe(Infinity);
    expect(coerceRowEditValue('', -Infinity)).toBe(-Infinity);
  });

  it('parses text against the baseline type', () => {
    expect(coerceRowEditValue('12', 10)).toBe(12);
    expect(coerceRowEditValue('hello', 'Ada')).toBe('hello');
    expect(() => coerceRowEditValue('letters', 10)).toThrow();
  });
});

describe('RowEditSession lifecycle', () => {
  it('starts inactive and flips only on the first start transition', () => {
    const session = new RowEditSession();
    expect(session.isActive()).toBe(false);
    expect(session.start(placement, columns)).toBe(true);
    expect(session.isActive()).toBe(true);
    expect(session.start(placement, columns)).toBe(false);
  });

  it('seeds draft text from baselines with null and undefined both empty', () => {
    const session = new RowEditSession();
    session.start(placement, [
      spec({ columnId: 'a', baseline: 'x' }),
      spec({ columnId: 'b', baseline: null }),
      spec({ columnId: 'c', baseline: undefined }),
      spec({ columnId: 'd', baseline: 42, numeric: true }),
    ]);
    expect(session.textOf('a')).toBe('x');
    expect(session.textOf('b')).toBe('');
    expect(session.textOf('c')).toBe('');
    expect(session.textOf('d')).toBe('42');
  });

  it('notifies on start, edits and teardown, and unsubscribes cleanly', () => {
    const session = new RowEditSession();
    const listener = vi.fn();
    const unsubscribe = session.subscribe(listener);
    session.start(placement, columns);
    expect(listener).toHaveBeenCalledOnce();
    session.setText('name', 'Grace');
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    session.setText('name', 'Howard');
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('ignores edits while inactive, on unknown columns, and identical text', () => {
    const session = new RowEditSession();
    session.setText('name', 'x');
    expect(session.textOf('name')).toBe('');
    session.start(placement, columns);
    const listener = vi.fn();
    session.subscribe(listener);
    session.setText('ghost', 'x');
    session.setText('name', 'Ada');
    expect(listener).not.toHaveBeenCalled();
  });

  it('snapshots columns in order with coercion and changed flags', () => {
    const session = new RowEditSession();
    session.start(placement, columns);
    session.setText('name', 'Grace');
    session.setText('city', 'Paris');
    session.setText('score', '');
    const result = session.snapshot();
    expect(result).not.toBeNull();
    expect(result!.placement).toBe(placement);
    expect(result!.columns.map(column => column.columnId)).toEqual(['name', 'city', 'score', 'upper']);
    const columnOf = (id: string) => result!.columns.find(column => column.columnId === id)!;
    expect(columnOf('name').value).toBe('Grace');
    expect(columnOf('name').changed).toBe(true);
    expect(columnOf('city').value).toBe('Paris');
    expect(columnOf('city').changed).toBe(true);
    expect(columnOf('score').value).toBeNull();
    expect(columnOf('score').changed).toBe(true);
    expect(columnOf('upper').changed).toBe(false);
    expect('field' in columnOf('upper')).toBe(false);
    expect(columnOf('name').field).toBe('name');
  });

  it('treats an untouched or emptied missing field as undefined with no change', () => {
    const session = new RowEditSession();
    session.start(placement, columns);
    const untouched = session.snapshot()!.columns.find(column => column.columnId === 'city')!;
    expect(untouched.value).toBeUndefined();
    expect(untouched.changed).toBe(false);
    session.setText('city', 'Paris');
    session.setText('city', '');
    const cleared = session.snapshot()!.columns.find(column => column.columnId === 'city')!;
    expect(cleared.value).toBeUndefined();
    expect(cleared.changed).toBe(false);
  });

  it('coerces an emptied explicit-null baseline to null and unchanged', () => {
    const session = new RowEditSession();
    session.start(placement, [spec({ columnId: 'city', field: 'city', baseline: null })]);
    const column = session.snapshot()!.columns[0]!;
    expect(column.value).toBeNull();
    expect(column.changed).toBe(false);
  });

  it('reports a getter-only draft as changed but field-less', () => {
    const session = new RowEditSession();
    session.start(placement, columns);
    session.setText('upper', 'LOVELACE');
    const result = session.snapshot()!;
    const upper = result.columns.find(column => column.columnId === 'upper')!;
    expect(upper.changed).toBe(true);
    expect(upper.field).toBeUndefined();
  });

  it('commit and cancel tear the session down and return the snapshot once', () => {
    const committed = new RowEditSession();
    committed.start(placement, columns);
    committed.setText('name', 'Grace');
    const result = committed.commit();
    expect(result!.columns).toHaveLength(4);
    expect(committed.isActive()).toBe(false);
    expect(committed.commit()).toBeNull();

    const cancelled = new RowEditSession();
    cancelled.start(placement, columns);
    expect(cancelled.cancel()).not.toBeNull();
    expect(cancelled.isActive()).toBe(false);
    expect(cancelled.cancel()).toBeNull();
  });

  it('reset releases state silently and stays idempotent', () => {
    const session = new RowEditSession();
    const listener = vi.fn();
    session.subscribe(listener);
    session.start(placement, columns);
    session.reset();
    expect(session.isActive()).toBe(false);
    expect(session.placement).toBeUndefined();
    expect(session.columns).toHaveLength(0);
    expect(session.textOf('name')).toBe('');
    const calls = listener.mock.calls.length;
    session.reset();
    expect(listener.mock.calls.length).toBe(calls);
  });

  it('rebind re-anchors a surviving session to the live row object and its index, keeping drafts', () => {
    const session = new RowEditSession();
    const listener = vi.fn();
    session.subscribe(listener);
    session.start(placement, columns, { id: 'r1', name: 'Ada' });
    session.setText('name', 'DRAFT');
    const swapped = { id: 'r1', name: 'MUTATED_NAME', city: 'MUTATED_CITY', score: 999 };

    session.rebind(swapped, 3);

    expect(session.isActive()).toBe(true);
    expect(session.data).toBe(swapped);
    expect(session.placement).toEqual({ rowId: 'r1', rowIndex: 3 });
    expect(session.textOf('name')).toBe('DRAFT');
    const snapshot = session.snapshot()!;
    expect(snapshot.placement.rowIndex).toBe(3);
    expect(listener).toHaveBeenCalled();
  });

  it('rebind is a silent no-op while the session is inactive', () => {
    const session = new RowEditSession();
    const listener = vi.fn();
    session.subscribe(listener);
    session.rebind({ id: 'r1' }, 2);
    expect(session.placement).toBeUndefined();
    expect(session.data).toBeUndefined();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('non-finite numeric baselines and signed zero', () => {
  it('seeds non-finite numeric baselines as empty text matching the number input', () => {
    const session = new RowEditSession();
    session.start(placement, [
      spec({ columnId: 'nan', field: 'nan', baseline: NaN, numeric: true }),
      spec({ columnId: 'inf', field: 'inf', baseline: Infinity, numeric: true }),
      spec({ columnId: 'finite', field: 'finite', baseline: 42, numeric: true }),
    ]);
    expect(session.textOf('nan')).toBe('');
    expect(session.textOf('inf')).toBe('');
    expect(session.textOf('finite')).toBe('42');
  });

  it('commits an untouched NaN box as the NaN baseline and flags it changed', () => {
    const session = new RowEditSession();
    session.start(placement, [spec({ columnId: 'score', field: 'score', baseline: NaN, numeric: true })]);
    const column = session.snapshot()!.columns[0]!;
    expect(column.text).toBe('');
    expect(column.value).toBeNaN();
    expect(column.changed).toBe(true);
  });

  it('re-seeding the empty text over a NaN baseline still reports the NaN baseline', () => {
    const session = new RowEditSession();
    session.start(placement, [spec({ columnId: 'score', field: 'score', baseline: NaN, numeric: true })]);
    session.setText('score', '5');
    session.setText('score', '');
    const column = session.snapshot()!.columns[0]!;
    expect(column.value).toBeNaN();
    expect(column.changed).toBe(true);
  });

  it('commits an untouched Infinity box as Infinity and flags it unchanged', () => {
    const session = new RowEditSession();
    session.start(placement, [spec({ columnId: 'score', field: 'score', baseline: Infinity, numeric: true })]);
    const column = session.snapshot()!.columns[0]!;
    expect(column.value).toBe(Infinity);
    expect(column.changed).toBe(false);
  });

  it('treats -0 and +0 as unchanged under === semantics', () => {
    const neg = new RowEditSession();
    neg.start(placement, [spec({ columnId: 'score', field: 'score', baseline: -0, numeric: true })]);
    neg.setText('score', '0');
    expect(neg.snapshot()!.columns[0]!.changed).toBe(false);
    const pos = new RowEditSession();
    pos.start(placement, [spec({ columnId: 'score', field: 'score', baseline: 0, numeric: true })]);
    pos.setText('score', '-0');
    expect(pos.snapshot()!.columns[0]!.changed).toBe(false);
  });
});
