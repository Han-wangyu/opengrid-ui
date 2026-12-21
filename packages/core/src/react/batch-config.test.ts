import { describe, expect, it, vi } from 'vitest';
import { BatchEditController } from '../engine/batch-controller';
import { BatchEditSession } from '../engine/batch-edit';
import { createBatchEditConfig, findBatchColumnDef } from './batch-config';
import type { BatchColumnDef } from './batch-config';
import type { BatchEditorTarget } from './types';

interface Row extends Record<string, unknown> {
  name: string;
  city: string;
}

interface Params {
  columnId: string;
  rowIndex: number;
  who: string;
}

interface Meta {
  columnId: string;
  field?: string;
}

const defs: BatchColumnDef<Params>[] = [
  { colId: 'name', field: 'name', editable: true },
  { colId: 'locked', field: 'city' },
  { colId: 'upper' },
  { children: [{ colId: 'nested', field: 'name', editable: params => params.who === 'me' }] },
];

function target(overrides: Partial<BatchEditorTarget<Row>> = {}): BatchEditorTarget<Row> {
  return {
    row: { name: 'alpha', city: 'Berlin' },
    rowId: 'r0',
    rowIndex: 0,
    columnId: 'name',
    value: 'alpha',
    ...overrides,
  };
}

function config(who = 'me', fallback?: BatchColumnDef<Params>) {
  const session = new BatchEditSession<Meta>();
  const describe = vi.fn((t: BatchEditorTarget<Row>, field: string | undefined): Meta => ({
    columnId: t.columnId,
    ...(field !== undefined ? { field } : {}),
  }));
  const built = createBatchEditConfig<Row, Meta, Params>({
    session,
    columnDefs: () => defs,
    ...(fallback ? { defaultColDef: () => fallback } : {}),
    editableParams: t => ({ columnId: t.columnId, rowIndex: t.rowIndex, who }),
    describe,
  });
  return { session, built, describe };
}

describe('findBatchColumnDef', () => {
  it('matches by colId, then field, and descends into group children', () => {
    expect(findBatchColumnDef(defs, 'name')?.colId).toBe('name');
    expect(findBatchColumnDef(defs, 'city')?.colId).toBe('locked');
    expect(findBatchColumnDef(defs, 'nested')?.field).toBe('name');
    expect(findBatchColumnDef(defs, 'missing')).toBeUndefined();
    expect(findBatchColumnDef(undefined, 'name')).toBeUndefined();
  });
});

describe('createBatchEditConfig value', () => {
  it('reads mapped fields and returns undefined for getter-only columns', () => {
    const { built } = config();
    const row: Row = { name: 'alpha', city: 'Berlin' };
    expect(built.value(row, 'name')).toBe('alpha');
    expect(built.value(row, 'upper')).toBeUndefined();
    expect(built.value(row, 'missing')).toBeUndefined();
  });

  it('treats an empty field as no row property access', () => {
    const session = new BatchEditSession<Meta>();
    const built = createBatchEditConfig<Row, Meta, Params>({
      session,
      columnDefs: () => [{ colId: 'blank', field: '', editable: true }],
      editableParams: target => ({ columnId: target.columnId, rowIndex: target.rowIndex, who: 'me' }),
    });
    const row = { name: 'alpha', city: 'Berlin', '': 'Blank' };
    expect(built.value(row, 'blank')).toBeUndefined();
  });
});

describe('createBatchEditConfig canEdit', () => {
  it('resolves static flags and omissions', () => {
    const { built } = config();
    expect(built.canEdit?.(target({ columnId: 'name' }))).toBe(true);
    expect(built.canEdit?.(target({ columnId: 'locked' }))).toBe(false);
    expect(built.canEdit?.(target({ columnId: 'upper' }))).toBe(false);
  });

  it('evaluates the callback with dialect params', () => {
    expect(config('me').built.canEdit?.(target({ columnId: 'nested' }))).toBe(true);
    expect(config('other').built.canEdit?.(target({ columnId: 'nested' }))).toBe(false);
  });

  it('uses a dialect resolver for generated duplicate column ids', () => {
    const session = new BatchEditSession<Meta>();
    const built = createBatchEditConfig<Row, Meta, Params>({
      session,
      columnDefs: () => defs,
      resolveDef: id => id === 'name_2' ? { field: 'city', editable: true } : undefined,
      editableParams: t => ({ columnId: t.columnId, rowIndex: t.rowIndex, who: 'me' }),
    });
    const open = target({ columnId: 'name_2' });
    expect(built.canEdit?.(open)).toBe(true);
    expect(built.value(open.row, open.columnId)).toBe('Berlin');
    expect(built.describe(open)).toEqual({ row: open.row, rowIndex: 0, field: 'city' });
  });

  it('falls back to defaultColDef when the column omits editable', () => {
    const { built } = config('me', { editable: true });
    expect(built.canEdit?.(target({ columnId: 'upper' }))).toBe(true);
  });
});

describe('createBatchEditConfig describe', () => {
  it('receives the resolved field, undefined for getter-only columns', () => {
    const { built, describe } = config();
    expect(built.describe(target({ columnId: 'name' }))).toEqual({ columnId: 'name', field: 'name' });
    expect(built.describe(target({ columnId: 'upper' }))).toEqual({ columnId: 'upper' });
  });
});

describe('createBatchEditConfig hooks', () => {
  it('forwards lifecycle callbacks and keeps the shared session', () => {
    const session = new BatchEditSession<Meta>();
    const onEngage = vi.fn();
    const onEditorOpen = vi.fn();
    const onEditorClose = vi.fn();
    const onImmediateCommit = vi.fn();
    const built = createBatchEditConfig<Row, Meta, Params>({
      session,
      columnDefs: () => defs,
      editableParams: t => ({ columnId: t.columnId, rowIndex: t.rowIndex, who: 'me' }),
      describe: t => ({ columnId: t.columnId }),
      onEngage,
      onEditorOpen,
      onEditorClose,
      onImmediateCommit,
    });
    const open = target();
    built.onEngage?.();
    built.onEditorOpen?.(open);
    built.onEditorClose?.(open, 'save', 'beta', 'alpha');
    const change = { rowId: 'r0', columnId: 'name', oldValue: 'alpha', newValue: 'beta', meta: { columnId: 'name' } };
    built.onImmediateCommit?.(change);
    expect(onEngage).toHaveBeenCalledOnce();
    expect(onEditorOpen).toHaveBeenCalledWith(open);
    expect(onEditorClose).toHaveBeenCalledWith(open, 'save', 'beta', 'alpha');
    expect(onImmediateCommit).toHaveBeenCalledWith(change);
    expect(built.session).toBe(session);
  });
});

function controllerHarness() {
  const emit = vi.fn();
  const controller = new BatchEditController<Meta>({
    tokens: {
      started: 'started',
      stopped: 'stopped',
      editorStarted: 'editor-started',
      editorStopped: 'editor-stopped',
      valueChanged: 'value-changed',
    },
    emit,
    api: 'api',
    context: () => 'ctx',
    cell: () => ({ row: {}, rowIndex: 0 }),
    mutate: () => true,
  });
  return { controller, emit };
}

describe('createBatchEditConfig controller wiring', () => {
  it('shares the controller session and forwards every lifecycle hook', () => {
    const { controller } = controllerHarness();
    const built = createBatchEditConfig<Row, Meta, Params>({
      controller,
      columnDefs: () => defs,
      editableParams: t => ({ columnId: t.columnId, rowIndex: t.rowIndex, who: 'me' }),
    });
    expect(built.session).toBe(controller.session);

    const started = vi.spyOn(controller, 'notifyStarted');
    const editorStarted = vi.spyOn(controller, 'notifyEditorStarted');
    const editorStopped = vi.spyOn(controller, 'notifyEditorStopped');
    const immediate = vi.spyOn(controller, 'notifyImmediate');
    const open = target();
    const change = { rowId: 'r0', columnId: 'name', oldValue: 'alpha', newValue: 'beta', meta: { columnId: 'name' } };
    built.onEngage?.();
    built.onEditorOpen?.(open);
    built.onEditorClose?.(open, 'save', 'beta', 'alpha');
    built.onImmediateCommit?.(change);
    expect(started).toHaveBeenCalledOnce();
    expect(editorStarted).toHaveBeenCalledWith(open);
    expect(editorStopped).toHaveBeenCalledWith(
      expect.objectContaining({ row: open.row, rowIndex: 0, columnId: 'name', value: 'beta' }),
      'save',
      'beta',
      'alpha',
      undefined,
    );
    expect(immediate).toHaveBeenCalledWith(change);
  });

  it('wires registerBeforeEnd and queueEditorStop onto the controller', () => {
    const { controller } = controllerHarness();
    const built = createBatchEditConfig<Row, Meta, Params>({
      controller,
      columnDefs: () => defs,
      editableParams: t => ({ columnId: t.columnId, rowIndex: t.rowIndex, who: 'me' }),
    });
    const hook = vi.fn();
    const unsubscribe = built.registerBeforeEnd?.(hook);
    // Inactive cancel is a no-op (probe14 S1), so the session must be active
    // for the before-end hook to run.
    controller.start();
    controller.cancel();
    expect(hook).toHaveBeenCalledWith(false);
    unsubscribe?.();
    controller.start();
    built.queueEditorStop?.(target(), 'session-end', 'alpha', 'alpha');
    expect((controller as unknown as { editorStopQueue: unknown[] }).editorStopQueue).toHaveLength(1);
  });

  it('explicit hooks override the controller defaults', () => {
    const { controller } = controllerHarness();
    const onEngage = vi.fn();
    const built = createBatchEditConfig<Row, Meta, Params>({
      controller,
      columnDefs: () => defs,
      editableParams: t => ({ columnId: t.columnId, rowIndex: t.rowIndex, who: 'me' }),
      onEngage,
    });
    built.onEngage?.();
    expect(onEngage).toHaveBeenCalledOnce();
    expect(controller.isActive()).toBe(false);
  });

  it('default describe emits placement plus the resolved field', () => {
    const { controller } = controllerHarness();
    const built = createBatchEditConfig<Row, Meta, Params>({
      controller,
      columnDefs: () => defs,
      editableParams: t => ({ columnId: t.columnId, rowIndex: t.rowIndex, who: 'me' }),
    });
    const pinned = target({ columnId: 'name', rowPinned: 'top', rowIndex: 2 });
    expect(built.describe(pinned)).toEqual({
      row: pinned.row,
      rowIndex: 2,
      rowPinned: 'top',
      field: 'name',
    });
    expect(built.describe(target({ columnId: 'upper' }))).toEqual({
      row: target().row,
      rowIndex: 0,
    });
  });

  it('ignores a non-record defaultColDef', () => {
    const { controller } = controllerHarness();
    const built = createBatchEditConfig<Row, Meta, Params>({
      controller,
      columnDefs: () => defs,
      defaultColDef: () => 'not-a-def',
      editableParams: t => ({ columnId: t.columnId, rowIndex: t.rowIndex, who: 'me' }),
    });
    expect(built.canEdit?.(target({ columnId: 'upper' }))).toBe(false);
  });

  it('throws when neither controller nor session is supplied', () => {
    expect(() =>
      createBatchEditConfig<Row, Meta, Params>({
        columnDefs: () => defs,
        editableParams: t => ({ columnId: t.columnId, rowIndex: t.rowIndex, who: 'me' }),
      }),
    ).toThrow('controller or session');
  });
});
