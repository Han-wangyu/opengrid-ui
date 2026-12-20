import { describe, expect, it, vi } from 'vitest';
import { createGridWith } from './create-grid';
import type { CompatGridBridge } from './react-host/compat-grid';
import type { MountGrid } from './react-host/mount-types';
import type { CompatGridOptions, CompatRowIdParams } from './types';

interface Harness {
  mount: MountGrid;
  bridge: CompatGridBridge | null;
  mountCalls: number;
}

function mountSpy(): Harness {
  const harness: Harness = { mount: null as unknown as MountGrid, bridge: null, mountCalls: 0 };
  harness.mount = vi.fn((_element, _options, bridge) => {
    harness.bridge = bridge as CompatGridBridge;
    harness.mountCalls += 1;
    return { unmount: vi.fn() };
  }) as unknown as MountGrid;
  return harness;
}

const nameColumn = [{ columnId: 'name', field: 'name', baseline: 'Ada', numeric: false }];

function startSession(bridge: CompatGridBridge, rowId = 'r1') {
  const session = bridge.rowEdit!.session;
  session.start({ rowId, rowIndex: 0 }, nameColumn, { id: rowId, name: 'Ada' });
  return { session, controller: bridge.rowEdit!.controller };
}

describe('createGridWith construction-time id resolution', () => {
  it('fails synchronously on a null getRowId with non-empty rowData and never mounts', () => {
    const harness = mountSpy();
    const options = { rowData: [{ id: 'r1' }], getRowId: null } as unknown as CompatGridOptions;
    expect(() => createGridWith(harness.mount, {} as HTMLElement, options))
      .toThrow(TypeError('getRowId is not a function'));
    expect(harness.mountCalls).toBe(0);
  });

  it('propagates a throwing getRowId verbatim before mount', () => {
    const harness = mountSpy();
    const options: CompatGridOptions = {
      rowData: [{ id: 'r1' }],
      getRowId: () => { throw new Error('boom-id'); },
    };
    expect(() => createGridWith(harness.mount, {} as HTMLElement, options)).toThrow('boom-id');
    expect(harness.mountCalls).toBe(0);
  });

  it('accepts a null getRowId with empty containers and returns the api', () => {
    const harness = mountSpy();
    const options = { rowData: [], getRowId: null } as unknown as CompatGridOptions;
    const api = createGridWith(harness.mount, {} as HTMLElement, options);
    expect(api.getGridId?.()).toMatch(/^og-compat-\d+$/);
    expect(harness.mountCalls).toBe(1);
  });
});

describe('createGridWith full-row identity seam', () => {
  const fullRow = (overrides: Partial<CompatGridOptions> = {}): CompatGridOptions => ({
    editType: 'fullRow',
    getRowId: params => params.data.id as string,
    rowData: [{ id: 'r1', name: 'Ada' }, { id: 'r2', name: 'Bob' }],
    columnDefs: [{ field: 'name' }],
    ...overrides,
  });

  // exactOptionalPropertyTypes forbids passing an explicit undefined for the
  // optional getRowId key; omit the key entirely to mirror the no-callback case.
  const fullRowWithoutId = (): CompatGridOptions => {
    const options = fullRow();
    delete options.getRowId;
    return options;
  };

  it('rebinds an open session onto the swapped-in object and its live index', () => {
    const harness = mountSpy();
    const api = createGridWith(harness.mount, {} as HTMLElement, fullRow());
    const { session, controller } = startSession(harness.bridge!);
    const cancelSpy = vi.spyOn(controller, 'cancel');
    const swapped = { id: 'r1', name: 'MUTATED_NAME' };

    api.updateGridOptions?.({ rowData: [{ id: 'r2', name: 'Bob' }, swapped] });

    expect(cancelSpy).not.toHaveBeenCalled();
    expect(session.isActive()).toBe(true);
    expect(session.data).toBe(swapped);
    expect(session.placement).toEqual({ rowId: 'r1', rowIndex: 1 });
  });

  it('cancels when the session started without a getRowId even if one is added mid-session', () => {
    const harness = mountSpy();
    const api = createGridWith(harness.mount, {} as HTMLElement, fullRowWithoutId());
    const { session, controller } = startSession(harness.bridge!);
    const seamSpy = vi.spyOn(controller, 'cancelFromRowModel');

    api.updateGridOptions?.({
      getRowId: (params: CompatRowIdParams) => params.data.id as string,
      rowData: [{ id: 'r1', name: 'Ada' }],
    });

    expect(seamSpy).toHaveBeenCalledOnce();
    expect(session.isActive()).toBe(false);
  });

  it('latches presence again on the next session after a prior cancel closed the first one', () => {
    const harness = mountSpy();
    const api = createGridWith(harness.mount, {} as HTMLElement, fullRowWithoutId());
    const bridge = harness.bridge!;
    const first = startSession(bridge);
    api.updateGridOptions?.({
      getRowId: (params: CompatRowIdParams) => params.data.id as string,
      rowData: [{ id: 'r1', name: 'Ada' }],
    });
    expect(first.session.isActive()).toBe(false);

    const second = startSession(bridge);
    const seamSpy = vi.spyOn(second.controller, 'cancelFromRowModel');
    api.updateGridOptions?.({ rowData: [{ id: 'r1', name: 'Ada' }] });
    expect(seamSpy).not.toHaveBeenCalled();
    expect(second.session.isActive()).toBe(true);
  });
});
