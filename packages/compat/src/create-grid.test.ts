import { describe, expect, it, vi } from 'vitest';
import { createGridWith } from './create-grid';
import type { MountGrid, MountedRoot } from './react/mount-types';
import type { CompatGridOptions } from './types';

interface ControlledMount {
  mount: ReturnType<typeof vi.fn> & MountGrid;
  calls: Array<{ element: HTMLElement; options: CompatGridOptions; guard: { isDestroyed(): boolean } }>;
  unmount: ReturnType<typeof vi.fn>;
  resolve(): void;
  reject(error: unknown): void;
}

function controlledMount(): ControlledMount {
  const calls: ControlledMount['calls'] = [];
  const unmount = vi.fn();
  let resolveMounted: ((root: MountedRoot | null) => void) | null = null;
  let rejectMounted: ((error: unknown) => void) | null = null;
  const mount = vi.fn((element, options, _bridge, guard, _api) => {
    calls.push({ element, options, guard });
    return new Promise<MountedRoot | null>((resolve, reject) => {
      resolveMounted = resolve;
      rejectMounted = reject;
    });
  }) as unknown as ControlledMount['mount'];
  return {
    mount,
    calls,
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
});
