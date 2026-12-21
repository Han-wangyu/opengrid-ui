import { describe, expect, it, vi } from 'vitest';
import { BatchEditController } from './batch-controller';
import type { BatchEditChange } from './batch-edit';
import type { CellValue } from './protocol';

interface Meta {
  id: number;
  rowIndex: number;
  rowPinned?: 'top' | 'bottom' | undefined;
}

const TOKENS = {
  started: 'batch-started',
  stopped: 'batch-stopped',
  editorStarted: 'cell-editor-started',
  editorStopped: 'cell-editor-stopped',
  valueChanged: 'cell-value-changed',
  startedOption: 'onStarted',
  stoppedOption: 'onStopped',
};

function harness() {
  const emit = vi.fn();
  const onStarted = vi.fn();
  const onStopped = vi.fn();
  const rows: Array<Record<string, CellValue>> = [{ a: 1 }, { b: 3 }];
  const mutate = vi.fn((change: BatchEditChange<Meta>) => {
    rows[change.meta.id]![change.columnId] = change.newValue;
    return true;
  });
  const controller = new BatchEditController<Meta>({
    tokens: TOKENS,
    emit,
    optionEvents: () => ({ onStarted, onStopped }),
    api: 'api',
    context: () => 'ctx',
    cell: meta => ({
      row: rows[meta.id]!,
      rowIndex: meta.rowIndex,
      ...(meta.rowPinned !== undefined ? { rowPinned: meta.rowPinned } : {}),
    }),
    mutate,
  });
  return { controller, emit, onStarted, onStopped, mutate, rows };
}

describe('BatchEditController before-end editor flushing', () => {
  it('runs before-end hooks while the session is still active', () => {
    const { controller } = harness();
    const seen: boolean[] = [];
    controller.onBeforeEnd(() => seen.push(controller.isActive()));
    controller.start();
    controller.cancel();
    expect(seen).toEqual([true]);
  });

  it('commit flushes valueChanged before the queued editor stop and batch stopped', () => {
    const { controller, emit } = harness();
    controller.start();
    controller.onBeforeEnd(commit => {
      expect(commit).toBe(true);
      controller.session.stage('r0', 'a', 1, 2, { id: 0, rowIndex: 0 });
      controller.queueEditorStop({
        ref: { row: {}, rowIndex: 0, columnId: 'a', value: 2 },
        flavor: 'save',
        typed: 2,
        baseline: 1,
      });
    });
    controller.commit();
    expect(emit.mock.calls.map(call => call[0])).toEqual([
      TOKENS.valueChanged,
      TOKENS.editorStopped,
      TOKENS.stopped,
    ]);
  });

  it('cancel flushes the queued session-end stop before the empty batch stopped', () => {
    const { controller, emit, mutate } = harness();
    controller.start();
    controller.session.engage();
    controller.onBeforeEnd(commit => {
      expect(commit).toBe(false);
      controller.queueEditorStop({
        ref: { row: {}, rowIndex: 0, columnId: 'a', value: 1 },
        flavor: 'session-end',
        typed: 1,
        baseline: 1,
      });
    });
    controller.cancel();
    expect(mutate).not.toHaveBeenCalled();
    expect(emit.mock.calls.map(call => call[0])).toEqual([
      TOKENS.editorStopped,
      TOKENS.stopped,
    ]);
    expect(emit.mock.calls[0]![0]).toBe(TOKENS.editorStopped);
    expect(Object.prototype.hasOwnProperty.call(emit.mock.calls[0]![1], 'newValue')).toBe(true);
    expect((emit.mock.calls[0]![1] as Record<string, unknown>).newValue).toBeUndefined();
  });

  it('a silent zero-engagement end drops any queued stops', () => {
    const { controller, emit } = harness();
    controller.start();
    controller.queueEditorStop({
      ref: { row: {}, rowIndex: 0, columnId: 'a', value: 1 },
      flavor: 'save',
      typed: 1,
      baseline: 1,
    });
    controller.commit();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe('BatchEditController inactive guards and queue hygiene', () => {
  const stop = (): Parameters<BatchEditController['queueEditorStop']>[0] => ({
    ref: { row: {}, rowIndex: 0, columnId: 'a', value: 1 },
    flavor: 'save',
    typed: 1,
    baseline: 1,
  });

  it('commit and cancel without a session never run before-end hooks (probe14 S1)', () => {
    const { controller, emit, mutate } = harness();
    const hook = vi.fn();
    controller.onBeforeEnd(hook);
    controller.commit();
    controller.cancel();
    expect(hook).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
    expect(mutate).not.toHaveBeenCalled();
    expect(controller.isActive()).toBe(false);
  });

  it('drops an inactive enqueue so a later engaged session never flushes it', () => {
    const { controller, emit } = harness();
    // No active session: the isActive() guard must refuse to park this stop.
    controller.queueEditorStop(stop());
    controller.start();
    controller.session.engage();
    // Engaged so commit() does not take the zero-engagement early return; an
    // empty queue therefore emits only the batch stop. Had the guard been
    // absent, the stale stop would flush an editorStopped before stopped.
    controller.commit();
    expect(emit.mock.calls.map(call => call[0])).toEqual([TOKENS.stopped]);
  });

  it('reset drains active-session stops so the next session does not flush them', () => {
    const { controller, emit } = harness();
    controller.start();
    controller.session.engage();
    controller.queueEditorStop(stop());
    controller.reset();
    // Fresh engaged session: only a clean batch stop is allowed. Without the
    // reset() queue clear, the prior stop would resurrect as editorStopped.
    controller.start();
    controller.session.engage();
    controller.commit();
    expect(emit.mock.calls.map(call => call[0])).toEqual([TOKENS.stopped]);
  });

  it('a throwing before-end hook still drains the queue without a stale stop', () => {
    const { controller, emit } = harness();
    controller.start();
    controller.session.engage();
    const offQueue = controller.onBeforeEnd(() => controller.queueEditorStop(stop()));
    const offThrow = controller.onBeforeEnd(() => { throw new Error('boom'); });
    expect(() => controller.commit()).toThrow('boom');
    expect(emit).not.toHaveBeenCalled();
    offQueue();
    offThrow();
    // The throwing commit ran its finally (queue drained) but never reached
    // session teardown, so the session stays active and engaged. A clean commit
    // now emits only the batch stop, proving the queued stop was not retained.
    controller.commit();
    expect(emit.mock.calls.map(call => call[0])).toEqual([TOKENS.stopped]);
  });
});

interface GenericMeta {
  row: Record<string, CellValue>;
  rowIndex: number;
  rowPinned?: 'top' | 'bottom' | undefined;
  field?: string | undefined;
}

describe('BatchEditController generic defaults', () => {
  it('reads placement from the default meta and gates mutation on field', () => {
    const emit = vi.fn();
    const controller = new BatchEditController<GenericMeta>({
      tokens: TOKENS,
      emit,
      api: 'api',
      context: () => 'ctx',
    });
    const row: Record<string, CellValue> = { name: 'alpha' };
    controller.start();
    controller.session.stage('r0', 'name', 'alpha', 'beta', { row, rowIndex: 1, rowPinned: 'top', field: 'name' });
    controller.session.stage('r1', 'upper', 'A', 'B', { row, rowIndex: 2 });
    controller.session.stage('r2', 'blank', '', 'changed', { row, rowIndex: 3, field: '' });
    controller.commit();

    expect(row.name).toBe('beta');
    expect(row['']).toBeUndefined();
    expect(emit.mock.calls.filter(call => call[0] === TOKENS.valueChanged)).toHaveLength(1);
    const stopped = emit.mock.calls.find(call => call[0] === TOKENS.stopped)![1] as {
      changes: Array<Record<string, unknown>>;
    };
    expect(stopped.changes[0]).toMatchObject({ rowPinned: 'top', rowIndex: 1, columnId: 'name' });
    expect(stopped.changes[1]).toMatchObject({ rowIndex: 2, columnId: 'upper' });
    expect(stopped.changes[1]!.rowPinned).toBeUndefined();
  });
});
