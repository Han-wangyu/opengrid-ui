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

function change(columnId: string, oldValue: CellValue, newValue: CellValue, id: number): BatchEditChange<Meta> {
  return {
    rowId: `r${id}`,
    columnId,
    oldValue,
    newValue,
    meta: { id, rowIndex: id },
  };
}

describe('BatchEditController gating', () => {
  it('tracks the active flag through start', () => {
    const { controller } = harness();
    expect(controller.isActive()).toBe(false);
    controller.start();
    expect(controller.isActive()).toBe(true);
  });

  it('fires nothing on commit or cancel without a session', () => {
    const { controller, emit, mutate } = harness();
    controller.commit();
    controller.cancel();
    expect(mutate).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it('ends a zero-edit session silently', () => {
    const commit = harness();
    commit.controller.start();
    commit.controller.commit();
    expect(commit.emit).not.toHaveBeenCalled();
    expect(commit.controller.isActive()).toBe(false);

    const cancel = harness();
    cancel.controller.start();
    cancel.controller.cancel();
    expect(cancel.emit).not.toHaveBeenCalled();
    expect(cancel.controller.isActive()).toBe(false);
  });

  it('mutates staged changes in order then emits one stopped event', () => {
    const { controller, emit, mutate } = harness();
    controller.start();
    controller.session.stage('r0', 'a', 1, 2, { id: 0, rowIndex: 0 });
    controller.session.stage('r1', 'b', 3, 4, { id: 1, rowIndex: 1 });
    controller.commit();

    expect(mutate.mock.calls.map(call => call[0]!.columnId)).toEqual(['a', 'b']);
    const valueEvents = emit.mock.calls.filter(call => call[0] === TOKENS.valueChanged);
    expect(valueEvents).toHaveLength(2);
    const stopped = emit.mock.calls.filter(call => call[0] === TOKENS.stopped);
    expect(stopped).toHaveLength(1);
    expect(stopped[0]![1]).toMatchObject({
      type: TOKENS.stopped,
      changes: [
        { rowPinned: undefined, rowIndex: 0, columnId: 'a', oldValue: 1, newValue: 2 },
        { rowPinned: undefined, rowIndex: 1, columnId: 'b', oldValue: 3, newValue: 4 },
      ],
      api: 'api',
      context: 'ctx',
    });
    expect(controller.isActive()).toBe(false);
  });

  it('cancel never mutates and reports an empty change list', () => {
    const { controller, emit, mutate } = harness();
    controller.start();
    controller.session.stage('r0', 'a', 1, 2, { id: 0, rowIndex: 0 });
    controller.cancel();
    expect(mutate).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledOnce();
    expect(emit.mock.calls[0]![0]).toBe(TOKENS.stopped);
    expect(emit.mock.calls[0]![1]).toMatchObject({ changes: [] });
  });

  it('reset drops the session silently and leaves staged work behind', () => {
    const { controller, emit, mutate } = harness();
    controller.start();
    controller.session.stage('r0', 'a', 1, 2, { id: 0, rowIndex: 0 });
    controller.reset();
    expect(controller.isActive()).toBe(false);
    expect(mutate).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
    controller.start();
    expect(controller.session.size).toBe(0);
  });

  it('read-only staged intents are reported in stopped but never mutated', () => {
    const emit = vi.fn();
    const controller = new BatchEditController<Meta>({
      tokens: TOKENS,
      emit,
      api: 'api',
      context: () => 'ctx',
      cell: meta => ({ row: {}, rowIndex: meta.rowIndex }),
      mutate: () => false,
    });
    controller.start();
    controller.session.stage('r0', 'upper', 'a', 'B', { id: 0, rowIndex: 0 });
    controller.commit();
    expect(emit.mock.calls.filter(call => call[0] === TOKENS.valueChanged)).toHaveLength(0);
    const stopped = emit.mock.calls.find(call => call[0] === TOKENS.stopped)![1] as {
      changes: Array<{ columnId: string }>;
    };
    expect(stopped.changes).toHaveLength(1);
    expect(stopped.changes[0]!.columnId).toBe('upper');
  });
});

describe('BatchEditController event presentation', () => {
  it('notifyStarted emits and mirrors onto the option callback', () => {
    const { controller, emit, onStarted } = harness();
    controller.notifyStarted();
    expect(emit).toHaveBeenCalledWith(TOKENS.started, {
      type: TOKENS.started,
      api: 'api',
      context: 'ctx',
    });
    expect(onStarted).toHaveBeenCalledOnce();
  });

  it('commit mirrors the stopped event onto the stopped option callback', () => {
    const { controller, onStopped } = harness();
    controller.start();
    controller.session.stage('r0', 'a', 1, 2, { id: 0, rowIndex: 0 });
    controller.commit();
    expect(onStopped).toHaveBeenCalledOnce();
    expect((onStopped.mock.calls[0]![0] as { type: string }).type).toBe(TOKENS.stopped);
  });

  it('skips the mirror when the option bag has no function for the key', () => {
    const emit = vi.fn();
    const controller = new BatchEditController<Meta>({
      tokens: TOKENS,
      emit,
      optionEvents: () => ({}),
      api: 'api',
      context: () => 'ctx',
      cell: meta => ({ row: {}, rowIndex: meta.rowIndex }),
      mutate: () => true,
    });
    expect(() => controller.notifyStarted()).not.toThrow();
  });

  it('editor started carries the shared cell keys', () => {
    const { controller, emit } = harness();
    controller.notifyEditorStarted({ row: { a: 1 }, rowIndex: 2, rowPinned: 'top', columnId: 'a', value: 1 });
    expect(emit.mock.calls[0]![1]).toEqual({
      type: TOKENS.editorStarted,
      data: { a: 1 },
      value: 1,
      rowIndex: 2,
      rowPinned: 'top',
      columnId: 'a',
      api: 'api',
      context: 'ctx',
    });
  });

  it('editor stopped on a cancel keeps all three value keys with the discarded text', () => {
    const { controller, emit } = harness();
    controller.notifyEditorStopped({ row: {}, rowIndex: 0, columnId: 'a', value: 1 }, 'cancel', 9, 1);
    const payload = emit.mock.calls[0]![1] as Record<string, unknown>;
    expect(payload).toMatchObject({
      type: TOKENS.editorStopped,
      value: 9,
      oldValue: 1,
      valueChanged: false,
    });
    expect(payload).toHaveProperty('newValue');
    expect(payload.newValue).toBeUndefined();
  });

  it('editor stopped on a same-tick retarget reports the discarded text in both value keys', () => {
    const { controller, emit } = harness();
    controller.notifyEditorStopped({ row: {}, rowIndex: 0, columnId: 'a', value: 1 }, 'retarget', 9, 1);
    expect(emit.mock.calls[0]![1]).toMatchObject({
      type: TOKENS.editorStopped,
      value: 9,
      newValue: 9,
      oldValue: 1,
      valueChanged: false,
    });
  });

  it('editor stopped on session teardown keeps an own-undefined newValue and anchors both values at the baseline', () => {
    const { controller, emit } = harness();
    controller.notifyEditorStopped({ row: {}, rowIndex: 0, columnId: 'a', value: 1 }, 'session-end', 9, 1);
    const payload = emit.mock.calls[0]![1] as Record<string, unknown>;
    expect(payload).toMatchObject({
      type: TOKENS.editorStopped,
      value: 1,
      oldValue: 1,
      valueChanged: false,
    });
    expect(Object.prototype.hasOwnProperty.call(payload, 'newValue')).toBe(true);
    expect(payload.newValue).toBeUndefined();
  });

  it('editor stopped with a save reports valueChanged and both values', () => {
    const { controller, emit } = harness();
    controller.notifyEditorStopped({ row: {}, rowIndex: 0, columnId: 'a', value: 1 }, 'save', 2, 1);
    expect(emit.mock.calls[0]![1]).toMatchObject({
      type: TOKENS.editorStopped,
      value: 2,
      valueChanged: true,
      oldValue: 1,
      newValue: 2,
    });
  });

  it('an unchanged save still carries newValue but reports valueChanged false', () => {
    const { controller, emit } = harness();
    controller.notifyEditorStopped({ row: {}, rowIndex: 0, columnId: 'a', value: 7 }, 'save', 7, 7);
    expect(emit.mock.calls[0]![1]).toMatchObject({
      type: TOKENS.editorStopped,
      value: 7,
      newValue: 7,
      oldValue: 7,
      valueChanged: false,
    });
  });

  it('ends an engaged-but-unstaged session with an empty stopped event on both commit and cancel', () => {
    const commit = harness();
    commit.controller.start();
    commit.controller.session.engage();
    commit.controller.commit();
    const commitStopped = commit.emit.mock.calls.filter(call => call[0] === TOKENS.stopped);
    expect(commitStopped).toHaveLength(1);
    expect(commitStopped[0]![1]).toMatchObject({ changes: [] });
    expect(commit.mutate).not.toHaveBeenCalled();

    const cancel = harness();
    cancel.controller.start();
    cancel.controller.session.engage();
    cancel.controller.cancel();
    const cancelStopped = cancel.emit.mock.calls.filter(call => call[0] === TOKENS.stopped);
    expect(cancelStopped).toHaveLength(1);
    expect(cancelStopped[0]![1]).toMatchObject({ changes: [] });
    expect(cancel.mutate).not.toHaveBeenCalled();
  });

  it('notifyImmediate mutates and emits one valueChanged with the edit source', () => {
    const { controller, emit, rows } = harness();
    controller.notifyImmediate(change('a', 1, 2, 0));
    expect(rows[0]!.a).toBe(2);
    expect(emit).toHaveBeenCalledOnce();
    expect(emit.mock.calls[0]![1]).toMatchObject({
      type: TOKENS.valueChanged,
      source: 'edit',
      columnId: 'a',
      data: rows[0],
      oldValue: 1,
      newValue: 2,
      newRawValue: 2,
      value: 2,
    });
  });

  it('notifyImmediate on a read-only intent stays silent', () => {
    const emit = vi.fn();
    const controller = new BatchEditController<Meta>({
      tokens: TOKENS,
      emit,
      api: 'api',
      context: () => 'ctx',
      cell: meta => ({ row: {}, rowIndex: meta.rowIndex }),
      mutate: () => false,
    });
    controller.notifyImmediate(change('a', 1, 2, 0));
    expect(emit).not.toHaveBeenCalled();
  });

  it('notifyImmediate on an unchanged value stays silent', () => {
    const { controller, emit, mutate, rows } = harness();
    controller.notifyImmediate(change('a', 1, 1, 0));
    expect(emit).not.toHaveBeenCalled();
    expect(mutate).not.toHaveBeenCalled();
    expect(rows[0]!.a).toBe(1);
  });

  it('a custom source token overrides the edit default', () => {
    const emit = vi.fn();
    const controller = new BatchEditController<Meta>({
      tokens: TOKENS,
      emit,
      source: 'paste',
      api: 'api',
      context: () => 'ctx',
      cell: meta => ({ row: {}, rowIndex: meta.rowIndex }),
      mutate: () => true,
    });
    controller.notifyImmediate(change('a', 1, 2, 0));
    expect((emit.mock.calls[0]![1] as { source: string }).source).toBe('paste');
  });
});
