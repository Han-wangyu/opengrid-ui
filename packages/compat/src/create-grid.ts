import type { GridHandle } from '@opengrid-ui/core';
import { createGridApi, type ApiContext } from './api/grid-api';
import { assertNoExcludedOptions } from './options/normalize';
import type { MountGrid, MountedRoot } from './react/mount-types';
import type { CompatGridApi, CompatGridOptions, CompatRow } from './types';

let gridSequence = 0;

export function createGridWith<T = CompatRow>(
  mount: MountGrid,
  element: HTMLElement,
  options: CompatGridOptions<T>,
): CompatGridApi {
  // Fail synchronously at call time, not as an async render exception.
  assertNoExcludedOptions(options);

  let handle: GridHandle<CompatRow> | null = null;
  let root: { unmount(): void } | null = null;
  let destroyed = false;

  const context: ApiContext = {
    gridId: `og-compat-${gridSequence += 1}`,
    getHandle: () => handle,
    isDestroyed: () => destroyed,
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      // Synchronous null-out: a renderer that defers ref cleanup until an
      // async unmount must not leave a stale GridHandle reachable from the api.
      handle = null;
      root?.unmount();
    },
  };
  const api = createGridApi(context);
  const bridge = {
    setHandle: (instance: GridHandle<CompatRow> | null) => {
      // A late ref(instance) after destroy must never resurrect the handle;
      // ref(null) cleanup is always accepted.
      if (destroyed && instance !== null) return;
      handle = instance;
    },
  };
  const guard = { isDestroyed: () => destroyed };

  // Public surface is generic over the caller's row type; the runtime engine
  // erases rows to CompatRow at this boundary.
  const settle = (mounted: MountedRoot | null): void => {
    if (!mounted) return;
    root = mounted;
    if (destroyed) mounted.unmount();
  };
  try {
    const mounted = mount(element, options as CompatGridOptions, bridge, guard, api);
    if (mounted && typeof (mounted as PromiseLike<MountedRoot | null>).then === 'function') {
      // Promise.resolve adopts any .then()-bearing object, including one whose
      // own .then returns undefined or that lacks .catch, and keeps failures in
      // both adoption and settle() inside this rejection channel.
      Promise.resolve(mounted as PromiseLike<MountedRoot | null>).then(settle).catch((error: unknown) => {
        console.error('[opengrid/compat] failed to mount grid', error);
      });
    } else {
      settle(mounted as MountedRoot | null);
    }
  } catch (error) {
    // One channel for every synchronous failure: mount validation throws, a
    // throwing .then getter, and a settle() whose unmount() raises. Async
    // rejections are handled by the promise .catch above.
    console.error('[opengrid/compat] failed to mount grid', error);
  }

  return api;
}

// Typed option constructor; currently an identity helper so migration code
// gets CompatGridOptions typing and a single place to add defaults later.
// Lives with createGridWith so neither package entry needs to import the
// other's barrel (the react17 entry must not pull in react-dom/client).
export function defineOptions<T = CompatRow>(options: CompatGridOptions<T>): CompatGridOptions<T> {
  return options;
}
