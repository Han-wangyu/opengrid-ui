import type { GridHandle, RowEditStartTarget } from '@opengrid-ui/core';
import { createColumnMenuHarness } from '@opengrid-ui/compat/column-menu';
import { createGridApi, type ApiContext } from './api/grid-api';
import { createBatchController } from './batch/batch-controller';
import type { BatchController } from './batch/batch-controller';
import { FindController } from './find/find-controller';
import { ROW_MODEL_KEYS, assertModelIdResolution, assertNoExcludedOptions, resolveGetRowId } from './options/normalize';
import type { MountGrid, MountedRoot } from '@opengrid-ui/compat/react-host';
import { createRowEditBridge } from './row-edit/row-edit-controller';
import type { RowEditBridge } from './row-edit/row-edit-controller';
import type { CompatGridApi, CompatGridOptions, CompatRow, EmitGridEvent } from './types';

let gridSequence = 0;

// Runs every teardown even when one throws: one failed resource release must
// not strand the remaining teardowns or block handle null-out/unmount. Each
// failure routes through console.error, and the drained list keeps no stale
// closures after destroy.
export function runTeardowns(teardowns: Array<() => void>): void {
  while (teardowns.length) {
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
  let queueOption: (resolve: () => unknown, payload: unknown) => void = () => {};
  let findController: FindController<CompatRow> | null = null;
  let batchController: BatchController | null = null;
  let rowEditBridge: RowEditBridge | null = null;
  const columnMenuHarness = createColumnMenuHarness(
    () => findController?.liveOptions ?? (options as CompatGridOptions<CompatRow>),
  );
  const teardowns: Array<() => void> = [];

  // Core presenters mirror events onto onXxx grid-option keys through this
  // bag. A hit queues a lazy resolver against the live option map, so at flush
  // time the newest handler runs (or nothing, when the key was cleared first).
  const enqueueOptionValue = (key: string) => (payload: Record<string, unknown>): void => {
    queueOption(() => findController?.liveOptions[key], payload);
  };
  const optionBag = new Proxy({} as Record<string, unknown>, {
    get: (_target, key) => {
      if (typeof key !== 'string' || !key.startsWith('on')) return undefined;
      return enqueueOptionValue(key);
    },
  });

  const dispatchOption = (type: string, payload: Record<string, unknown>): void => {
    const key = `on${type.charAt(0).toUpperCase()}${type.slice(1)}`;
    enqueueOptionValue(key)(payload);
  };

  const registerTeardown = (fn: () => void): void => {
    // A teardown registered after destroy cannot wait for the next destroy
    // (there is none): release its resource immediately, with the same
    // failure isolation the destroy-time run gets.
    if (destroyed) {
      runTeardowns([fn]);
      return;
    }
    teardowns.push(fn);
  };

  const context: ApiContext = {
    gridId: `og-compat-${gridSequence += 1}`,
    getHandle: () => handle,
    isDestroyed: () => destroyed,
    destroy: () => {
      if (destroyed) return;
      // v37 queues the mid-session row stop before its teardown runs: enqueue
      // while the gate is still open, then flip destroyed synchronously so the
      // timer drains api listeners (isDestroyed already true) while the option
      // channel stays silent and drafts are discarded without value events.
      if (rowEditBridge?.session.isActive()) {
        rowEditBridge.controller.notifyDestroyed(rowEditBridge.session);
      }
      // Queue popup close before the API gate closes: direct listeners receive
      // it after isDestroyed() becomes true, while option callbacks are skipped.
      columnMenuHarness.dismiss();
      destroyed = true;
      rowEditBridge?.session.reset();
      rowEditBridge = null;
      // Drop find state (row references, listeners) before unmount; the null
      // controller makes every api find* bridge resolve to the same optional
      // no-op a missing bean gives upstream after gridPreDestroyed.
      findController?.destroy();
      findController = null;
      // Mid-batch destroy is silent: no batchEditingStopped, pending edits
      // discarded with the session before React unmounts.
      batchController?.reset();
      batchController = null;
      runTeardowns(teardowns);
      // Synchronous null-out: a renderer that defers ref cleanup until an
      // async unmount must not leave a stale GridHandle reachable from the api.
      handle = null;
      root?.unmount();
    },
    registerEmitter: (emit: EmitGridEvent): void => {
      emitEvent = emit;
    },
    registerOptionEmitter: (enqueue): void => {
      queueOption = enqueue;
    },
    registerTeardown,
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
    rowEdit: {
      enabled: () => findController?.liveOptions.editType === 'fullRow',
      start: target => context.getHandle()?.rowEdit?.startEditingCell(target) ?? false,
      stop: cancel => context.getHandle()?.rowEdit?.stopEditing(cancel),
      isActive: () => rowEditBridge?.session.isActive() ?? false,
    },
  };
  const api = createGridApi(context, columnMenuHarness);
  // v37's initial row-model load resolves every node id synchronously inside
  // createGrid: an invalid or throwing getRowId fails construction before any
  // mount, while empty/null containers create no nodes and pass.
  assertModelIdResolution(
    options as CompatGridOptions<CompatRow>,
    ROW_MODEL_KEYS,
    api,
    () => options.context,
  );
  // v37 row-node identity rule: a rowData/pinned* commit cancels the full-row
  // session when the edited node's identity disappears from its own container.
  // Without a getRowId callback at either endpoint, nodes are positional and
  // every own-container commit destroys them; the start-time presence latches
  // because adding the callback mid-session does not retroactively save it.
  let getRowIdAtStart = false;
  let sessionWasActive = false;
  const onRowModelCommit = (next: CompatGridOptions<CompatRow>, modelKeys: readonly string[]): void => {
    const bridge = rowEditBridge;
    if (!bridge?.session.isActive()) return;
    const placement = bridge.session.placement;
    if (!placement) return;
    const containerKey: 'rowData' | 'pinnedTopRowData' | 'pinnedBottomRowData' = placement.rowPinned === 'top'
      ? 'pinnedTopRowData'
      : placement.rowPinned === 'bottom' ? 'pinnedBottomRowData' : 'rowData';
    if (!modelKeys.includes(containerKey)) return;
    if (getRowIdAtStart && typeof next.getRowId === 'function') {
      const getId = resolveGetRowId(next, api);
      const list = next[containerKey] ?? [];
      const matchedIndex = list.findIndex(
        (row, index) => String(getId(row, index)) === placement.rowId,
      );
      const matchedRow = list[matchedIndex];
      if (matchedRow !== undefined) {
        // Same-id swap or reorder: the node survives; re-anchor the open session
        // to the live object and its current container index.
        bridge.session.rebind(matchedRow, matchedIndex);
        return;
      }
    }
    const row = bridge.session.data;
    const result = bridge.session.cancel();
    if (result) bridge.controller.cancelFromRowModel(result, row);
  };
  // A columnDefs commit rebuilds the definition baseline while preserving
  // surviving user state; row-model-only commits never reach the controller.
  findController = new FindController<CompatRow>({
    options: options as CompatGridOptions<CompatRow>,
    api,
    emitEvent: (type, props) => emitEvent(type, props),
    emitOption: (type, props) => dispatchOption(type, props),
    scrollToRow: (index) => context.getHandle()?.scrollToRow(index),
    onRowModelCommit: columnMenuHarness.wrapCommit(onRowModelCommit),
    columnIds: columnMenuHarness.columnIds,
    isColumnHidden: id => columnMenuHarness.isColumnHidden(id),
    trackHistory: false,
  });
  const compatOptions = options as CompatGridOptions<CompatRow>;
  const liveOptions = (): CompatGridOptions =>
    findController?.liveOptions ?? compatOptions;
  batchController = createBatchController({
    api,
    options: () => findController!.liveOptions,
    optionEvents: () => optionBag,
    emit: (type, props) => emitEvent(type, props),
  });
  rowEditBridge = createRowEditBridge({
    api,
    options: () => findController!.liveOptions,
    optionEvents: () => optionBag,
    emit: (type, props) => emitEvent(type, props),
  });
  // Latch getRowId presence on the inactive-to-active edge: the flag is fixed
  // for the whole session, so a mid-session option toggle cannot rewrite history.
  rowEditBridge.session.subscribe(() => {
    const active = rowEditBridge?.session.isActive() ?? false;
    if (active && !sessionWasActive) {
      getRowIdAtStart = typeof findController?.liveOptions.getRowId === 'function';
    }
    sessionWasActive = active;
  });
  const menuFields = columnMenuHarness.install(
    api,
    liveOptions,
    emitEvent,
    dispatchOption,
    registerTeardown,
  );
  let hiddenIds = new Set(menuFields.state.getHidden());
  registerTeardown(menuFields.state.subscribe(() => {
    const next = menuFields.state.getHidden();
    if (next.size === hiddenIds.size && [...hiddenIds].every(id => next.has(id))) return;
    hiddenIds = new Set(next);
    findController?.engine.refresh(true);
  }));
  findController?.engine.refresh(true);
  const bridge = {
    setHandle: (instance: GridHandle<CompatRow> | null) => {
      // A late ref(instance) after destroy must never resurrect the handle;
      // ref(null) cleanup is always accepted.
      if (destroyed && instance !== null) return;
      handle = instance;
    },
    batch: batchController,
    rowEdit: rowEditBridge,
    ...menuFields,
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
