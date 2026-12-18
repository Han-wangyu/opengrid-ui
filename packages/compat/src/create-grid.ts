import type { GridHandle } from '@opengrid-ui/core';
import { createGridApi, type ApiContext } from './api/grid-api';
import { createBatchController } from './batch/batch-controller';
import type { BatchController } from './batch/batch-controller';
import { FindController } from './find/find-controller';
import { assertNoExcludedOptions } from './options/normalize';
import type { MountGrid, MountedRoot } from './react/mount-types';
import type { CompatGridApi, CompatGridOptions, CompatRow, EmitGridEvent } from './types';

let gridSequence = 0;

// Runs every teardown even when one throws: one failed resource release must
// not strand the remaining teardowns or block handle null-out/unmount. Each
// failure routes through console.error, and the drained list keeps no stale
// closures after destroy.
export function runTeardowns(teardowns: Array<() => void>): void {
  while (teardowns.length > 0) {
    const teardown = teardowns.shift();
    if (!teardown) continue;
    try {
      teardown();
    } catch (error) {
      console.error('[opengrid/compat] teardown failed', error);
    }
  }
}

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
  // The api-level emitter is created inside createGridApi; the register hook
  // hands its dispatch function back so find events can reach api listeners.
  let emitEvent: EmitGridEvent = () => false;
  let findController: FindController<CompatRow> | null = null;
  let batchController: BatchController | null = null;
  const teardowns: Array<() => void> = [];

  const context: ApiContext = {
    gridId: `og-compat-${gridSequence += 1}`,
    getHandle: () => handle,
    isDestroyed: () => destroyed,
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      // Drop find state (row references, listeners) before unmount; the null
      // controller makes every api find* bridge resolve to the same optional
      // no-op a missing bean gives upstream after gridPreDestroyed.
      findController?.destroy();
      findController = null;
      // Mid-batch destroy is silent: no batchEditingStopped, pending edits
      // discarded with the session before React unmounts.
      batchController?.reset();
      batchController = null;
      // Release api-level infrastructure (the event emitter) so post-destroy
      // dispatch is silent and listener closures do not retain grid data.
      runTeardowns(teardowns);
      // Synchronous null-out: a renderer that defers ref cleanup until an
      // async unmount must not leave a stale GridHandle reachable from the api.
      handle = null;
      root?.unmount();
    },
    registerEmitter: (emit: EmitGridEvent): void => {
      emitEvent = emit;
    },
    registerTeardown: (fn: () => void): void => {
      // A teardown registered after destroy cannot wait for the next destroy
      // (there is none): release its resource immediately, with the same
      // failure isolation the destroy-time run gets.
      if (destroyed) {
        runTeardowns([fn]);
        return;
      }
      teardowns.push(fn);
    },
    find: {
      engine: () => findController?.engine ?? null,
      setGridOption: (name, value) => findController?.setGridOption(name, value),
      updateGridOptions: (partial) => findController?.updateGridOptions(partial),
      getGridOption: (name) => findController?.getGridOption(name),
    },
    batch: {
      start: () => batchController?.start(),
      commit: () => batchController?.commit(),
      cancel: () => batchController?.cancel(),
      isActive: () => batchController?.isActive() ?? false,
    },
  };
  const api = createGridApi(context);
  findController = new FindController<CompatRow>({
    options: options as CompatGridOptions<CompatRow>,
    api,
    emitEvent: (type, props) => emitEvent(type, props),
    scrollToRow: (index) => context.getHandle()?.scrollToRow(index),
  });
  batchController = createBatchController({
    api,
    options: () => findController!.liveOptions,
    emit: (type, props) => emitEvent(type, props),
  });
  const bridge = {
    setHandle: (instance: GridHandle<CompatRow> | null) => {
      // A late ref(instance) after destroy must never resurrect the handle;
      // ref(null) cleanup is always accepted.
      if (destroyed && instance !== null) return;
      handle = instance;
    },
    batch: batchController,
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
    const mounted = mount(element, options as CompatGridOptions, bridge, guard, api, findController);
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
