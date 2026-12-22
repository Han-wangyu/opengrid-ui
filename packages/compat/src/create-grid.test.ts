import { describe, expect, it, vi } from 'vitest';
import { createGridWith, runTeardowns } from './create-grid';
import type { CompatGridBridge } from './react-host/compat-grid';
import type { MountGrid, MountedRoot } from './react-host/mount-types';
import type { CompatGridOptions } from './types';

interface ControlledMount {
  mount: ReturnType<typeof vi.fn> & MountGrid;
  calls: Array<{ element: HTMLElement; options: CompatGridOptions; guard: { isDestroyed(): boolean } }>;
  bridge: CompatGridBridge | null;
  unmount: ReturnType<typeof vi.fn>;
  resolve(): void;
  reject(error: unknown): void;
}

function controlledMount(): ControlledMount {
  const calls: ControlledMount['calls'] = [];
  const unmount = vi.fn();
  let resolveMounted: ((root: MountedRoot | null) => void) | null = null;
  let rejectMounted: ((error: unknown) => void) | null = null;
  let bridge: CompatGridBridge | null = null;
  const mount = vi.fn((element, options, mountedBridge, guard, _api) => {
    bridge = mountedBridge;
    calls.push({ element, options, guard });
    return new Promise<MountedRoot | null>((resolve, reject) => {
      resolveMounted = resolve;
      rejectMounted = reject;
    });
  }) as unknown as ControlledMount['mount'];
  return {
    mount,
    calls,
    get bridge() { return bridge; },
    unmount,
    resolve: () => resolveMounted?.({ unmount }),
    reject: (error) => rejectMounted?.(error),
  };
}

describe('createGridWith', () => {
  it('throws synchronously on excluded options and never mounts', () => {
    const controlled = controlledMount();
    expect(() => createGridWith(controlled.mount, {} as HTMLElement, { licenseKey: 'x' }))
      .toThrow(/categorically excluded/);
    expect(controlled.mount).not.toHaveBeenCalled();
  });

  it('returns the api before the async mount settles', () => {
    const controlled = controlledMount();
    const api = createGridWith(controlled.mount, {} as HTMLElement, { rowData: [] });
    expect(api.getGridId?.()).toMatch(/^og-compat-\d+$/);
    expect(controlled.mount).toHaveBeenCalledOnce();
  });

  it('replays pre-mount calls in order so both axes survive', () => {
    const controlled = controlledMount();
    const api = createGridWith(controlled.mount, {} as HTMLElement, {});
    const scrollToRow = vi.fn();
    api.ensureIndexVisible?.(4, 'top');
    api.ensureIndexVisible?.(8, 'bottom');
    api.ensureColumnVisible?.('c9', 'middle');
    controlled.bridge?.setHandle({ scrollToRow } as never);
    expect(scrollToRow).toHaveBeenCalledTimes(3);
    expect(scrollToRow.mock.calls).toEqual([
      [4, undefined, 0],
      [8, undefined, 1],
      [null, 'c9', undefined, 0.5],
    ]);
  });

  it('unmounts through the mounted root on destroy', async () => {
    const controlled = controlledMount();
    const api = createGridWith(controlled.mount, {} as HTMLElement, {});
    controlled.resolve();
    await Promise.resolve();
    await Promise.resolve();
    api.destroy?.();
    expect(controlled.unmount).toHaveBeenCalledOnce();
    api.destroy?.();
    expect(controlled.unmount).toHaveBeenCalledOnce();
  });

  it('drops the handle on destroy and rejects a late ref resurrection', async () => {
    const controlled = controlledMount();
    const api = createGridWith(controlled.mount, {} as HTMLElement, {});
    const scrollToRow = vi.fn();
    controlled.bridge?.setHandle({ scrollToRow } as never);
    controlled.resolve();
    await Promise.resolve();
    await Promise.resolve();

    api.ensureIndexVisible?.(10);
    expect(scrollToRow).toHaveBeenCalledWith(10, undefined, undefined);

    api.destroy?.();
    api.ensureIndexVisible?.(11);
    expect(scrollToRow).toHaveBeenCalledOnce();

    // A renderer whose ref(instance) lands after destroy cannot revive the handle.
    controlled.bridge?.setHandle({ scrollToRow } as never);
    api.ensureIndexVisible?.(12);
    expect(scrollToRow).toHaveBeenCalledOnce();

    // ref(null) cleanup stays accepted and keeps the handle empty.
    controlled.bridge?.setHandle(null);
    api.ensureIndexVisible?.(13);
    expect(scrollToRow).toHaveBeenCalledOnce();
  });

  it('unmounts a root that resolves after destroy was called', async () => {
    const controlled = controlledMount();
    const api = createGridWith(controlled.mount, {} as HTMLElement, {});
    api.destroy?.();
    controlled.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(controlled.unmount).toHaveBeenCalledOnce();
    expect(api.isDestroyed?.()).toBe(true);
  });

  it('treats a null mount result as destroyed and keeps no root', async () => {
    const unmount = vi.fn();
    const mount: MountGrid = vi.fn(async (_element, _options, _bridge, guard) => {
      await Promise.resolve();
      if (guard.isDestroyed()) return null;
      return { unmount };
    });
    const api = createGridWith(mount, {} as HTMLElement, {});
    api.destroy?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(unmount).not.toHaveBeenCalled();
  });

  it('surfaces mount failures through console.error without an unhandled rejection', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const controlled = controlledMount();
    createGridWith(controlled.mount, {} as HTMLElement, {});
    controlled.reject(new Error('boom'));
    await Promise.resolve();
    await Promise.resolve();
    expect(errorSpy).toHaveBeenCalledWith('[opengrid/compat] failed to mount grid', expect.any(Error));
    errorSpy.mockRestore();
  });

  it('keeps grids on the same element independently destroyable', async () => {
    const first = controlledMount();
    const second = controlledMount();
    const element = {} as HTMLElement;
    const firstApi = createGridWith(first.mount, element, {});
    const secondApi = createGridWith(second.mount, element, {});
    expect(firstApi.getGridId?.()).not.toBe(secondApi.getGridId?.());
    first.resolve();
    second.resolve();
    await Promise.resolve();
    await Promise.resolve();
    firstApi.destroy?.();
    expect(first.unmount).toHaveBeenCalledOnce();
    expect(second.unmount).not.toHaveBeenCalled();
  });

  it('settles a synchronous create -> destroy -> create sequence on one element', () => {
    const unmount = vi.fn();
    const mount = vi.fn(() => ({ unmount })) as unknown as MountGrid;
    const element = {} as HTMLElement;

    const firstApi = createGridWith(mount, element, { rowData: [] });
    expect(mount).toHaveBeenCalledOnce();
    firstApi.destroy?.();
    expect(unmount).toHaveBeenCalledOnce();

    const secondApi = createGridWith(mount, element, { rowData: [] });
    expect(mount).toHaveBeenCalledTimes(2);
    secondApi.destroy?.();
    expect(unmount).toHaveBeenCalledTimes(2);
  });

  it('routes a synchronous mount throw through console.error and still returns the api', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mount = vi.fn(() => {
      throw new Error('Target container is not a DOM element');
    }) as unknown as MountGrid;
    const api = createGridWith(mount, {} as HTMLElement, { rowData: [] });
    expect(api.getGridId?.()).toMatch(/^og-compat-\d+$/);
    expect(errorSpy).toHaveBeenCalledWith(
      '[opengrid/compat] failed to mount grid',
      expect.any(Error),
    );
    expect(() => api.destroy?.()).not.toThrow();
    errorSpy.mockRestore();
  });

  it('adopts a .then()-only thenable that has no .catch method', async () => {
    const unmount = vi.fn();
    const thenOnly = {
      then(resolve: (root: MountedRoot) => void) {
        resolve({ unmount });
        return undefined;
      },
    };
    const mount = vi.fn(() => thenOnly) as unknown as MountGrid;
    const api = createGridWith(mount, {} as HTMLElement, { rowData: [] });
    await Promise.resolve();
    await Promise.resolve();
    api.destroy?.();
    expect(unmount).toHaveBeenCalledOnce();
  });

  it('routes a rejecting .then()-only thenable through console.error', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const thenOnly = {
      then(_resolve: unknown, reject: (error: unknown) => void) {
        reject(new Error('legacy mount failed'));
        return undefined;
      },
    };
    const mount = vi.fn(() => thenOnly) as unknown as MountGrid;
    expect(() => createGridWith(mount, {} as HTMLElement, { rowData: [] })).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(errorSpy).toHaveBeenCalledWith('[opengrid/compat] failed to mount grid', expect.any(Error));
    errorSpy.mockRestore();
  });

  it('survives a thenable whose .then getter throws synchronously', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const evilThenable = {};
    Object.defineProperty(evilThenable, 'then', {
      get() { throw new Error('then getter explodes'); },
      configurable: true,
    });
    const mount = vi.fn(() => evilThenable) as unknown as MountGrid;
    let api: ReturnType<typeof createGridWith> | undefined;
    expect(() => { api = createGridWith(mount, {} as HTMLElement, { rowData: [] }); }).not.toThrow();
    expect(api?.getGridId?.()).toMatch(/^og-compat-\d+$/);
    expect(errorSpy).toHaveBeenCalledWith('[opengrid/compat] failed to mount grid', expect.any(Error));
    errorSpy.mockRestore();
  });

  it('routes a synchronous settle unmount failure through console.error', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mount: MountGrid = ((_element, _options, _bridge, _guard, api) => {
      api.destroy?.();
      return { unmount: () => { throw new Error('unmount explodes'); } };
    }) as MountGrid;
    expect(() => createGridWith(mount, {} as HTMLElement, { rowData: [] })).not.toThrow();
    expect(errorSpy).toHaveBeenCalledWith('[opengrid/compat] failed to mount grid', expect.any(Error));
    errorSpy.mockRestore();
  });
});

describe('row-model option commits and full-row session identity', () => {
  const fullRowOptions = (): CompatGridOptions => ({
    editType: 'fullRow',
    getRowId: params => params.data.id as string,
    rowData: [
      { id: 'r1', name: 'Ada' },
      { id: 'r2', name: 'Bob' },
    ],
    columnDefs: [{ field: 'name' }],
  });

  function activeSession(controlled: ControlledMount) {
    const bridge = controlled.bridge!;
    const session = bridge.rowEdit!.session;
    session.start(
      { rowId: 'r1', rowIndex: 0 },
      [{ columnId: 'name', field: 'name', baseline: 'Ada', numeric: false }],
      { id: 'r1', name: 'Ada' },
    );
    return { session, controller: bridge.rowEdit!.controller };
  }

  it('cancels the session when a rowData commit removes the edited row id', () => {
    const controlled = controlledMount();
    const api = createGridWith(controlled.mount, {} as HTMLElement, fullRowOptions());
    const { session, controller } = activeSession(controlled);
    const seamSpy = vi.spyOn(controller, 'cancelFromRowModel');
    api.updateGridOptions?.({ rowData: [{ id: 'gone', name: 'X' }] });
    expect(seamSpy).toHaveBeenCalledOnce();
    expect(session.isActive()).toBe(false);
  });

  it('keeps the session across same-id swaps, reorders and other-container commits', () => {
    const controlled = controlledMount();
    const options = fullRowOptions();
    options.pinnedTopRowData = [{ id: 'pt1', name: 'TOP' }];
    const api = createGridWith(controlled.mount, {} as HTMLElement, options);
    const { session, controller } = activeSession(controlled);
    const seamSpy = vi.spyOn(controller, 'cancelFromRowModel');

    api.updateGridOptions?.({ rowData: [{ id: 'r2', name: 'Bob' }, { id: 'r1', name: 'Ada' }] });
    expect(seamSpy).not.toHaveBeenCalled();
    expect(session.isActive()).toBe(true);

    api.updateGridOptions?.({ pinnedTopRowData: [{ id: 'pt1', name: 'MUT' }] });
    expect(seamSpy).not.toHaveBeenCalled();
    expect(session.isActive()).toBe(true);

    api.setGridOption?.('rowHeight', 40);
    expect(seamSpy).not.toHaveBeenCalled();
    expect(session.isActive()).toBe(true);
  });

  it('cancels a pinned-top session when its pinned container loses the row id', () => {
    const controlled = controlledMount();
    const options: CompatGridOptions = {
      editType: 'fullRow',
      getRowId: params => params.data.id as string,
      rowData: [{ id: 'r1', name: 'Ada' }],
      pinnedTopRowData: [{ id: 'pt1', name: 'TOP' }],
      columnDefs: [{ field: 'name' }],
    };
    const api = createGridWith(controlled.mount, {} as HTMLElement, options);
    const bridge = controlled.bridge!;
    const session = bridge.rowEdit!.session;
    session.start(
      { rowId: 'pt1', rowIndex: 0, rowPinned: 'top' },
      [{ columnId: 'name', field: 'name', baseline: 'TOP', numeric: false }],
      { id: 'pt1', name: 'TOP' },
    );
    const seamSpy = vi.spyOn(bridge.rowEdit!.controller, 'cancelFromRowModel');
    api.updateGridOptions?.({ pinnedTopRowData: [{ id: 'brand-new', name: 'N1' }] });
    expect(seamSpy).toHaveBeenCalledOnce();
    expect(session.isActive()).toBe(false);
  });
});

describe('runTeardowns', () => {
  it('isolates a throwing teardown so later teardowns still run and the list drains', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const first = vi.fn(() => { throw new Error('teardown boom'); });
    const second = vi.fn();
    const third = vi.fn();
    const teardowns: Array<() => void> = [first, second, third];
    expect(() => runTeardowns(teardowns)).not.toThrow();
    expect(first).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledOnce();
    expect(third).toHaveBeenCalledOnce();
    expect(teardowns).toHaveLength(0);
    expect(errorSpy).toHaveBeenCalledWith(
      '[opengrid/compat] teardown failed',
      expect.any(Error),
    );
    errorSpy.mockRestore();
  });

  it('treats an empty teardown list as a non-throwing no-op', () => {
    expect(() => runTeardowns([])).not.toThrow();
  });
});
