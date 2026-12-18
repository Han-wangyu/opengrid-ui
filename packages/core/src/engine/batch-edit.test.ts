import { describe, expect, it, vi } from 'vitest';
import { BatchEditSession } from './batch-edit';

describe('BatchEditSession lifecycle', () => {
  it('starts inactive and flips only on the first start transition', () => {
    const session = new BatchEditSession();
    expect(session.isActive()).toBe(false);
    expect(session.start()).toBe(true);
    expect(session.isActive()).toBe(true);
    expect(session.start()).toBe(false);
    expect(session.isActive()).toBe(true);
  });

  it('notifies subscribers on start and session teardown', () => {
    const session = new BatchEditSession();
    const listener = vi.fn();
    session.subscribe(listener);
    session.start();
    expect(listener).toHaveBeenCalledOnce();
    session.commit();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('unsubscribes independently per registration', () => {
    const session = new BatchEditSession();
    const first = vi.fn();
    const second = vi.fn();
    const unsubscribeFirst = session.subscribe(first);
    session.subscribe(second);
    unsubscribeFirst();
    session.start();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledOnce();
  });

  it('commit and cancel outside an active session return null and notify nobody', () => {
    const session = new BatchEditSession();
    const listener = vi.fn();
    session.subscribe(listener);
    expect(session.commit()).toBeNull();
    expect(session.cancel()).toBeNull();
    expect(listener).not.toHaveBeenCalled();
  });

  it('tears down silently on reset without requiring an active session', () => {
    const session = new BatchEditSession();
    const listener = vi.fn();
    session.subscribe(listener);
    session.start();
    session.stage('r1', 'name', 'Ada', 'Ada2', { order: 1 });
    expect(session.isActive()).toBe(true);
    const callsBeforeReset = listener.mock.calls.length;
    session.reset();
    expect(session.isActive()).toBe(false);
    expect(session.size).toBe(0);
    expect(session.pendingValue('r1', 'name')).toBeUndefined();
    // Destroy-time reset must not bump subscribers: no event may be re-entered.
    expect(listener.mock.calls.length).toBe(callsBeforeReset);
    session.reset();
    expect(listener.mock.calls.length).toBe(callsBeforeReset);
  });
});

describe('BatchEditSession engagement', () => {
  it('latches on the first engagement only while a session is active', () => {
    const session = new BatchEditSession();
    expect(session.engage()).toBe(false);
    session.start();
    expect(session.isEngaged()).toBe(false);
    expect(session.engage()).toBe(true);
    expect(session.isEngaged()).toBe(true);
    expect(session.engage()).toBe(false);
  });

  it('resets engagement for every new session', () => {
    const session = new BatchEditSession();
    session.start();
    session.engage();
    session.cancel();
    session.start();
    expect(session.isEngaged()).toBe(false);
    expect(session.engage()).toBe(true);
  });
});

describe('BatchEditSession staging', () => {
  it('ignores stages arriving without an active session', () => {
    const session = new BatchEditSession();
    session.stage('r1', 'name', 'Ada', 'Ada2', {});
    expect(session.size).toBe(0);
    expect(session.pendingValue('r1', 'name')).toBeUndefined();
  });

  it('stages first-write order and preserves every change record', () => {
    const session = new BatchEditSession<{ order: number }>();
    session.start();
    session.stage('r1', 'name', 'Ada', 'Ada2', { order: 1 });
    session.stage('r2', 'city', 'London', 'Paris', { order: 2 });
    session.stage('r3', 'score', 10, 42, { order: 3 });
    expect(session.snapshot().map(change => `${change.rowId}:${change.columnId}`)).toEqual([
      'r1:name', 'r2:city', 'r3:score',
    ]);
    expect(session.pendingValue('r2', 'city')).toBe('Paris');
    expect(session.hasPending('r2', 'city')).toBe(true);
    expect(session.hasPending('r2', 'name')).toBe(false);
  });

  it('collapses repeated edits of one cell onto one record keeping the original baseline', () => {
    const session = new BatchEditSession();
    session.start();
    session.stage('r1', 'name', 'Ada', 'Ada1', {});
    session.stage('r1', 'name', 'Ada', 'Ada2', {});
    expect(session.size).toBe(1);
    const [change] = session.snapshot();
    expect(change).toMatchObject({ rowId: 'r1', columnId: 'name', oldValue: 'Ada', newValue: 'Ada2' });
  });

  it('exposes the staged baseline separately from the pending value', () => {
    const session = new BatchEditSession();
    session.start();
    expect(session.baselineValue('r1', 'name')).toBeUndefined();
    session.stage('r1', 'name', 'Ada', 'Ada1', {});
    session.stage('r1', 'name', 'Ada', 'Ada2', {});
    expect(session.pendingValue('r1', 'name')).toBe('Ada2');
    expect(session.baselineValue('r1', 'name')).toBe('Ada');
  });

  it('removes the stage when a re-edit restores the original baseline', () => {
    const session = new BatchEditSession();
    session.start();
    session.stage('r1', 'name', 'Ada', 'Ada1', {});
    session.stage('r1', 'name', 'Ada', 'Ada', {});
    expect(session.size).toBe(0);
    expect(session.hasPending('r1', 'name')).toBe(false);
  });

  it('never stages a value identical to the committed baseline', () => {
    const session = new BatchEditSession();
    session.start();
    session.stage('r1', 'name', 'Ada', 'Ada', {});
    expect(session.size).toBe(0);
  });

  it('distinguishes composite keys sharing a row id or column id', () => {
    const session = new BatchEditSession();
    session.start();
    session.stage('r1', 'name', 'a', 'b', {});
    session.stage('r1', 'city', 'a', 'b', {});
    session.stage('r2', 'name', 'a', 'b', {});
    expect(session.size).toBe(3);
  });

  it('keeps NUL-bearing row and column ids collision-free via the length segment', () => {
    const session = new BatchEditSession();
    session.start();
    // Under a plain NUL join both pairs serialize to the same key.
    session.stage('a\u0000b', 'c', 1, 2, {});
    session.stage('a', 'b\u0000c', 3, 4, {});
    expect(session.size).toBe(2);
    expect(session.pendingValue('a\u0000b', 'c')).toBe(2);
    expect(session.pendingValue('a', 'b\u0000c')).toBe(4);
  });

  it('uses SameValue equality so numeric and boolean edits behave precisely', () => {
    const session = new BatchEditSession();
    session.start();
    session.stage('r1', 'score', 10, 10, {});
    expect(session.size).toBe(0);
    session.stage('r1', 'flag', false, true, {});
    expect(session.size).toBe(1);
    session.stage('r1', 'flag', false, false, {});
    expect(session.size).toBe(0);
  });

  it('keeps top, body and bottom containers isolated when default row ids collide', () => {
    const session = new BatchEditSession();
    session.start();
    // Without getRowId every container's first row carries positional id "0".
    session.stage('0', 'name', 'PIN', 'PINCHG', { where: 'top' }, 'top');
    session.stage('0', 'name', 'BODY', 'BODYCHG', { where: 'body' });
    session.stage('0', 'name', 'BOT', 'BOTCHG', { where: 'bottom' }, 'bottom');
    expect(session.size).toBe(3);
    expect(session.pendingValue('0', 'name', 'top')).toBe('PINCHG');
    expect(session.pendingValue('0', 'name')).toBe('BODYCHG');
    expect(session.pendingValue('0', 'name', 'bottom')).toBe('BOTCHG');
    expect(session.hasPending('0', 'name', 'top')).toBe(true);
    expect(session.baselineValue('0', 'name', 'top')).toBe('PIN');
    expect(session.baselineValue('0', 'name')).toBe('BODY');
  });

  it('restoring one container never removes the stage in another', () => {
    const session = new BatchEditSession();
    session.start();
    session.stage('0', 'name', 'PIN', 'PINCHG', {}, 'top');
    session.stage('0', 'name', 'BODY', 'BODYCHG', {});
    session.stage('0', 'name', 'BODY', 'BODY', {});
    expect(session.size).toBe(1);
    expect(session.hasPending('0', 'name', 'top')).toBe(true);
    expect(session.hasPending('0', 'name')).toBe(false);
  });

  it('preserves a legitimate null pending value and exposes the whole record', () => {
    const session = new BatchEditSession();
    session.start();
    session.stage('r1', 'score', 10, null, {});
    expect(session.pendingValue('r1', 'score')).toBeNull();
    const change = session.pendingChange('r1', 'score');
    expect(change).toMatchObject({ rowId: 'r1', columnId: 'score', oldValue: 10, newValue: null });
    // Null is a real staged value, distinct from "no stage" (undefined).
    expect(session.hasPending('r1', 'score')).toBe(true);
    expect(session.pendingValue('r1', 'name')).toBeUndefined();
  });
});

describe('BatchEditSession missing-field baseline (probe16)', () => {
  it('keeps an undefined baseline own-enumerable and distinct from an explicit null', () => {
    const session = new BatchEditSession();
    session.start();
    // r1 is missing the field: its runtime value is undefined, not null.
    session.stage('r1', 'note', undefined, 'hello', {});
    // r2 carries an explicit null in the same column.
    session.stage('r2', 'note', null, 'world', {});
    const missing = session.pendingChange('r1', 'note');
    const explicitNull = session.pendingChange('r2', 'note');
    if (!missing || !explicitNull) throw new Error('expected both stages to be present');
    expect(missing).toMatchObject({ newValue: 'hello' });
    expect(missing.oldValue).toBeUndefined();
    expect(explicitNull.oldValue).toBeNull();
    // oldValue stays an own-enumerable key on both records; only the value
    // differs, mirroring the v37 ownKeys contract where undefined is not dropped.
    expect(Object.prototype.hasOwnProperty.call(missing, 'oldValue')).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(explicitNull, 'oldValue')).toBe(true);
    expect(Object.keys(missing)).toContain('oldValue');
    // SameValue keeps undefined and null from collapsing into one another.
    expect(Object.is(missing.oldValue, explicitNull.oldValue)).toBe(false);
  });

  it('preserves the undefined baseline across re-edits and treats a cleared cell as null, not no-change', () => {
    const session = new BatchEditSession();
    session.start();
    session.stage('r1', 'note', undefined, 'hello', {});
    expect(session.size).toBe(1);
    expect(session.baselineValue('r1', 'note')).toBeUndefined();
    expect(session.pendingValue('r1', 'note')).toBe('hello');
    // A repeat edit collapses onto the same record, keeping the first baseline.
    session.stage('r1', 'note', undefined, 'hello-2', {});
    expect(session.size).toBe(1);
    expect(session.baselineValue('r1', 'note')).toBeUndefined();
    expect(session.pendingValue('r1', 'note')).toBe('hello-2');
    // Clearing the editor coerces empty text to null; Object.is(null,
    // undefined) is false, so the stage survives with a null pending value and
    // still reports the original undefined baseline rather than being removed.
    session.stage('r1', 'note', undefined, null, {});
    expect(session.size).toBe(1);
    const change = session.pendingChange('r1', 'note');
    if (!change) throw new Error('expected the stage to survive a clear-to-null');
    expect(change.oldValue).toBeUndefined();
    expect(change.newValue).toBeNull();
  });

  it('stages an explicit null new value against a missing field as a real edit', () => {
    const session = new BatchEditSession();
    session.start();
    // Object.is(null, undefined) is false: clearing a missing field is an edit.
    session.stage('r1', 'note', undefined, null, {});
    expect(session.size).toBe(1);
    const change = session.pendingChange('r1', 'note');
    if (!change) throw new Error('expected the stage to be present');
    expect(change.oldValue).toBeUndefined();
    expect(change.newValue).toBeNull();
  });
});

describe('BatchEditSession commit and cancel', () => {
  it('commit returns the ordered snapshot and deactivates the session', () => {
    const session = new BatchEditSession<{ tag: string }>();
    session.start();
    session.stage('r1', 'name', 'Ada', 'Ada2', { tag: 'first' });
    session.stage('r2', 'name', 'Bob', 'Bob2', { tag: 'second' });
    const changes = session.commit();
    expect(changes).toHaveLength(2);
    expect(changes?.map(change => change.meta.tag)).toEqual(['first', 'second']);
    expect(session.isActive()).toBe(false);
    expect(session.size).toBe(0);
    expect(session.commit()).toBeNull();
  });

  it('an empty session still closes on commit, leaving event gating to the caller', () => {
    const session = new BatchEditSession();
    session.start();
    const changes = session.commit();
    expect(changes).toEqual([]);
    expect(session.isActive()).toBe(false);
  });

  it('cancel returns the staged list but every later pending read is empty', () => {
    const session = new BatchEditSession();
    session.start();
    session.stage('r1', 'name', 'Ada', 'Ada2', {});
    const changes = session.cancel();
    expect(changes).toHaveLength(1);
    expect(session.isActive()).toBe(false);
    expect(session.pendingValue('r1', 'name')).toBeUndefined();
    expect(session.cancel()).toBeNull();
  });

  it('uses the last committed value as the baseline of the next session', () => {
    const session = new BatchEditSession();
    session.start();
    session.stage('r1', 'name', 'Ada', 'Ada2', {});
    session.commit();
    session.start();
    session.stage('r1', 'name', 'Ada2', 'Ada3', {});
    const [change] = session.snapshot();
    expect(change).toMatchObject({ oldValue: 'Ada2', newValue: 'Ada3' });
  });
});
