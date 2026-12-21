import type { BatchEditorTarget } from '@opengrid-ui/core';
import { describe, expect, it, vi } from 'vitest';
import { createBatchController } from './batch-controller';
import { buildBatchConfig } from './batch-options';
import type {
  CompatEditableParams,
  CompatGridApi,
  CompatGridOptions,
  CompatRow,
  CompatValueGetterParams,
} from '../types';

const api = { gridId: 'api' } as unknown as CompatGridApi;

function controller(): ReturnType<typeof createBatchController> {
  return createBatchController({ api, options: () => ({}), emit: vi.fn() });
}

function target(overrides: Partial<BatchEditorTarget<CompatRow>> = {}): BatchEditorTarget<CompatRow> {
  return {
    row: { name: 'alpha', dyn: 1 },
    rowId: 'r0',
    rowIndex: 0,
    columnId: 'name',
    value: 'alpha',
    ...overrides,
  };
}

const options: CompatGridOptions = {
  context: { trace: true },
  columnDefs: [
    { colId: 'name', field: 'name', editable: true },
    { colId: 'locked', field: 'locked' },
    { colId: 'upper' },
    {
      colId: 'shout',
      valueGetter: params => (params.data ? `!${String(params.data.name)}!` : null),
    },
    {
      colId: 'dyn',
      field: 'dyn',
      editable: params => params.rowIndex === 0 && params.context === options.context,
    },
  ],
  defaultColDef: { editable: false },
};

describe('buildBatchConfig value accessor', () => {
  it('reads the mapped field and returns undefined for getter-only columns', () => {
    const config = buildBatchConfig(controller(), options, api);
    const row: CompatRow = { name: 'alpha', upper: 'ALPHA' };
    expect(config.value(row, 'name')).toBe('alpha');
    expect(config.value(row, 'upper')).toBeUndefined();
    expect(config.value(row, 'missing')).toBeUndefined();
  });

  it('uses the valueGetter result as the staged baseline for fieldless columns', () => {
    const config = buildBatchConfig(controller(), options, api);
    const row: CompatRow = { name: 'alpha' };
    expect(config.value(row, 'shout')).toBe('!alpha!');
    // Pinned-row-style undefined data resolves to null, never throws.
    expect(config.value(undefined as unknown as CompatRow, 'shout')).toBeNull();
  });

  it('passes the dialect api and context into the valueGetter params', () => {
    const valueGetter = vi.fn((_params: CompatValueGetterParams) => 'x');
    const getterOptions: CompatGridOptions = {
      context: { trace: true },
      columnDefs: [{ colId: 'g', valueGetter }],
    };
    const config = buildBatchConfig(controller(), getterOptions, api);
    config.value({ name: 'alpha' }, 'g');
    const params = valueGetter.mock.calls[0]![0]!;
    expect(params.api).toBe(api);
    expect(params.context).toEqual({ trace: true });
    expect(params.node).toBeNull();
    expect(params.colDef.colId).toBe('g');
  });
});

describe('buildBatchConfig canEdit', () => {
  it('resolves the static editable flag', () => {
    const config = buildBatchConfig(controller(), options, api);
    expect(config.canEdit?.(target({ columnId: 'name' }))).toBe(true);
    expect(config.canEdit?.(target({ columnId: 'locked' }))).toBe(false);
  });

  it('falls back to defaultColDef.editable when the column omits the flag', () => {
    const config = buildBatchConfig(controller(), options, api);
    // `upper` has no editable of its own; defaultColDef supplies false.
    expect(config.canEdit?.(target({ columnId: 'upper' }))).toBe(false);
  });

  it('evaluates the callback form with the v37 editable params shape', () => {
    const config = buildBatchConfig(controller(), options, api);
    expect(config.canEdit?.(target({ columnId: 'dyn', rowIndex: 0 }))).toBe(true);
    expect(config.canEdit?.(target({ columnId: 'dyn', rowIndex: 1 }))).toBe(false);
  });

  it('passes rowPinned only for pinned targets and never a node bean', () => {
    const editable = vi.fn((_params: CompatEditableParams) => true);
    const pinnedOptions: CompatGridOptions = {
      columnDefs: [{ colId: 'name', field: 'name', editable }],
    };
    const config = buildBatchConfig(controller(), pinnedOptions, api);
    config.canEdit?.(target({ rowPinned: 'top', rowIndex: 0 }));
    const params = editable.mock.calls[0]![0]!;
    expect(params.node).toBeNull();
    expect(params.rowPinned).toBe('top');
    expect(params.api).toBe(api);
    expect(params.columnId).toBe('name');
  });

  it('treats a missing defaultColDef as non-editable', () => {
    const minimal: CompatGridOptions = { columnDefs: [{ colId: 'upper' }] };
    const config = buildBatchConfig(controller(), minimal, api);
    expect(config.canEdit?.(target({ columnId: 'upper' }))).toBe(false);
  });
});

describe('buildBatchConfig describe', () => {
  it('attaches the writable field and placement metadata', () => {
    const config = buildBatchConfig(controller(), options, api);
    expect(config.describe(target({ columnId: 'name' }))).toEqual({
      row: target().row,
      rowIndex: 0,
      field: 'name',
    });
    expect(config.describe(target({ columnId: 'upper', rowPinned: 'bottom', rowIndex: 2 }))).toEqual({
      row: target().row,
      rowIndex: 2,
      rowPinned: 'bottom',
    });
  });
});

describe('buildBatchConfig default value resolution', () => {
  it('inherits defaultColDef.field for values and write-back metadata', () => {
    const config = buildBatchConfig(controller(), {
      columnDefs: [{ colId: 'v1', headerName: 'V1' }],
      defaultColDef: { field: 'name' },
    }, api);
    expect(config.value(target().row, 'v1')).toBe('alpha');
    expect(config.describe?.(target({ columnId: 'v1' }))).toMatchObject({ field: 'name' });
  });

  it('inherits defaultColDef.valueGetter with the effective colDef', () => {
    const valueGetter = vi.fn((params: CompatValueGetterParams) => `DEF:${String(params.data?.name)}`);
    const config = buildBatchConfig(controller(), {
      columnDefs: [{ colId: 'v1', headerName: 'V1' }],
      defaultColDef: { field: 'name', valueGetter },
    }, api);
    expect(config.value(target().row, 'v1')).toBe('DEF:alpha');
    expect(valueGetter.mock.calls[0]![0].colDef).toMatchObject({ colId: 'v1', field: 'name' });
  });
});

describe('buildBatchConfig event bridge', () => {
  it('onEngage dispatches the lazy started event', () => {
    const batch = controller();
    const spy = vi.spyOn(batch, 'notifyStarted');
    buildBatchConfig(batch, options, api).onEngage?.();
    expect(spy).toHaveBeenCalledOnce();
  });

  it('editor open/close forward cell refs including the saved value', () => {
    const batch = controller();
    const openSpy = vi.spyOn(batch, 'notifyEditorStarted');
    const closeSpy = vi.spyOn(batch, 'notifyEditorStopped');
    const config = buildBatchConfig(batch, options, api);
    const open = target({ rowPinned: 'top' });
    config.onEditorOpen?.(open);
    expect(openSpy.mock.calls[0]![0]).toMatchObject({ columnId: 'name', rowPinned: 'top' });
    config.onEditorClose?.(open, 'save', 'beta', 'alpha');
    expect(closeSpy.mock.calls[0]![0]).toMatchObject({ columnId: 'name' });
    expect(closeSpy.mock.calls[0]![1]).toBe('save');
    expect(closeSpy.mock.calls[0]![2]).toBe('beta');
    expect(closeSpy.mock.calls[0]![3]).toBe('alpha');
  });

  it('onImmediateCommit routes through the controller', () => {
    const batch = controller();
    const spy = vi.spyOn(batch, 'notifyImmediate');
    const config = buildBatchConfig(batch, options, api);
    const change = {
      rowId: 'r0',
      columnId: 'name',
      oldValue: 'alpha',
      newValue: 'beta',
      meta: { row: target().row, rowIndex: 0, field: 'name' },
    };
    config.onImmediateCommit?.(change);
    expect(spy).toHaveBeenCalledWith(change);
  });
});
