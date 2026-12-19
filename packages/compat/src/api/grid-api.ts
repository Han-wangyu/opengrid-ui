import { DeferredEventBus, type BatchStartTarget, type GridHandle } from '@opengrid-ui/core';
import { emitApiDiagnostic } from '../diagnostics';
import { isExcludedKey } from '../exclusions';
import { isRecord } from '../guards';
import type { FindEngine } from '../find/find-engine';
import type {
  CompatFindCellParams,
  CompatFindCellValueParams,
} from '../find/find-types';
import { KNOWN_API_METHODS } from '../manifest';
import type { CompatGridApi, CompatRow, EmitGridEvent } from '../types';

export interface FindApiBridge {
  engine(): FindEngine<CompatRow> | null;
  setGridOption(name: unknown, value: unknown): void;
  updateGridOptions(options: unknown): void;
  getGridOption(name: unknown): unknown;
}

export interface BatchApiBridge {
  start(): void;
  commit(): void;
  cancel(): void;
  isActive(): boolean;
}

export interface RowEditApiBridge {
  enabled(): boolean;
  start(target: BatchStartTarget): boolean;
  stop(cancel?: boolean): void;
  isActive(): boolean;
}

export interface ApiContext {
  readonly gridId: string;
  getHandle(): GridHandle<Record<string, unknown>> | null;
  destroy(): void;
  isDestroyed(): boolean;
  readonly registerEmitter?: (emit: EmitGridEvent) => void;
  // Receives the bus's option-channel enqueue: the resolver runs at flush time
  // against the live option map, so replacing or clearing an onXxx handler
  // before the timer fires changes what actually runs, and a destroy before
  // the timer drops the entry while already-queued api listeners still drain.
  readonly registerOptionEmitter?: (
    enqueue: (resolve: () => unknown, payload: unknown) => void,
  ) => void;
  readonly registerTeardown?: (fn: () => void) => void;
  readonly find?: FindApiBridge;
  readonly batch?: BatchApiBridge;
  readonly rowEdit?: RowEditApiBridge;
}

function asFindCellParams(value: unknown): CompatFindCellParams {
  if (!isRecord(value) || !('node' in value) || !('column' in value)) {
    throw new TypeError('findGetNumMatches');
  }
  return value as unknown as CompatFindCellParams;
}

function asFindCellValueParams(value: unknown): CompatFindCellValueParams {
  if (!isRecord(value) || !('node' in value) || !('column' in value) || !('value' in value)) {
    throw new TypeError('findGetParts');
  }
  return value as unknown as CompatFindCellValueParams;
}

// v37 StartEditingCellParams: { rowIndex, colKey: string | Column, rowPinned?,
// key? }. A Column instance carries its colId structurally; anything else is a
// silent refusal so malformed probes never open an editor on the wrong cell.
function asStartEditingTarget(value: unknown): BatchStartTarget | null {
  if (!isRecord(value)) return null;
  // Numeric strings coerce like the upstream runtime; empty strings, NaN,
  // non-integers and negatives fail silently rather than opening the wrong cell.
  const raw = value.rowIndex;
  const rowIndex = typeof raw === 'string' && raw.trim() ? Number(raw) : raw;
  if (typeof rowIndex !== 'number' || !Number.isInteger(rowIndex) || rowIndex < 0) return null;
  const colKey = value.colKey;
  const columnId = typeof colKey === 'string'
    ? colKey
    : isRecord(colKey)
      ? typeof colKey.getColId === 'function'
        ? (colKey as { getColId(): unknown }).getColId()
        : typeof colKey.getId === 'function'
          ? (colKey as { getId(): unknown }).getId()
          : colKey.colId
      : undefined;
  if (typeof columnId !== 'string') return null;
  const target: BatchStartTarget = { rowIndex, columnId };
  if (value.rowPinned === 'top' || value.rowPinned === 'bottom') target.rowPinned = value.rowPinned;
  if (typeof value.key === 'string') target.key = value.key;
  return target;
}

// Leading read prefixes (getDisplayedRowCount, isDestroyed, forEachNode) plus
// v37 module-prefixed reads (paginationGetCurrentPage, paginationIsLastPageFound,
// findGetActiveMatch, ...): the read segment sits behind a camelCase module
// prefix. Every embedded Get/Is surface member is a read; no write method
// carries such a segment.
const READ_NAME = /^(get|is|forEach)|(Get|Is)[A-Z]/;
const BOOLEAN_NAME = /^is|Is[A-Z]/;
// Probe names that host tooling and loggers access without intending a call.
const PASS_THROUGH_PROPS: readonly string[] = ['then', 'toJSON'];

// Mapped-pending handlers close over nothing but the method name, so one
// wrapper per name is shared across every proxy and repeated reads keep
// identity (api.getDisplayedRowCount === api.getDisplayedRowCount). Only
// ledger names are cached: the map is bounded by the 272-method v37 surface,
// while dynamic probes and excluded keys get ephemeral handlers.
const PENDING_HANDLERS = new Map<string, (...args: unknown[]) => unknown>();
function pendingHandler(name: string): (...args: unknown[]) => unknown {
  const cached = PENDING_HANDLERS.get(name);
  if (cached) return cached;
  const handler = (): unknown => {
    if (isExcludedKey(name)) {
      throw new Error(`GridApi.${name}() is categorically excluded`);
    }
    if (!KNOWN_API_METHODS.has(name)) {
      throw new TypeError(`GridApi.${name}() is not part of the v37 grid surface`);
    }
    // Active names resolve through the concrete api map before this handler is
    // ever reached, so every known name here is genuinely mapped-pending.
    emitApiDiagnostic(name);
    if (READ_NAME.test(name)) return BOOLEAN_NAME.test(name) ? false : undefined;
    // Mapped-pending write methods must never pretend the operation happened.
    throw new Error(`GridApi.${name}() mapped-pending`);
  };
  if (KNOWN_API_METHODS.has(name)) PENDING_HANDLERS.set(name, handler);
  return handler;
}

// Public events other than these six lifecycle boundaries are delivered on a
// per-turn macrotask queue: a dispatch snapshots every current listener into
// one batch and a single timer flushes it, so listeners never run on the
// dispatching stack, removeEventListener after dispatch cannot unqueue a
// snapshot, and entries queued before destroy still drain afterwards.
const SYNC_EVENT_TYPES = new Set([
  'gridPreDestroyed',
  'fillStart',
  'pasteStart',
  'exportStart',
  'exportEnd',
  'issueRaised',
]);

// Event names use the DOM EventTarget contract, which matches the
// addEventListener/removeEventListener/dispatchEvent shape of the upstream api.
function createActiveApi(
  context: ApiContext,
  self: () => CompatGridApi,
): Record<string, (...args: unknown[]) => unknown> {
  // The generic macrotask queue ships from core; the v37 lifecycle event set
  // and the dialect error label stay in this facade.
  const bus = new DeferredEventBus(
    () => context.isDestroyed(),
    SYNC_EVENT_TYPES,
    (error) => console.error('[opengrid/compat] event listener failed', error),
  );
  context.registerEmitter?.((type: string, props: Record<string, unknown>): boolean => {
    if (context.isDestroyed()) return false;
    const event = new Event(type);
    // Event.type is a read-only accessor; assigning it via Object.assign throws
    // in strict mode, so the carrier props exclude the type tag.
    const { type: _type, ...rest } = props;
    Object.assign(event, rest);
    return bus.dispatch(type, event);
  });
  context.registerOptionEmitter?.((resolve, payload) => bus.enqueueOption(resolve, payload));
  // Null prototype so Object.prototype names never shadow ledger methods.
  const active = Object.create(null) as Record<string, (...args: unknown[]) => unknown>;
  Object.assign(active, {
    destroy: () => context.destroy(),
    isDestroyed: () => context.isDestroyed(),
    getGridId: () => context.gridId,
    ensureIndexVisible: (index: unknown) => {
      if (typeof index === 'number') context.getHandle()?.scrollToRow(index);
    },
    addEventListener: (event: unknown, listener: unknown) => {
      if (typeof event !== 'string' || typeof listener !== 'function') return;
      bus.add(event, listener as (payload: unknown) => void);
    },
    removeEventListener: (event: unknown, listener: unknown) => {
      if (typeof event !== 'string' || typeof listener !== 'function') return;
      bus.remove(event, listener as (payload: unknown) => void);
    },
    // v37 GridApi.dispatchEvent is a void contract: the boolean bus result is
    // an internal seam of the registered emitter, not a public return value.
    dispatchEvent: (event: unknown) => {
      // Post-destroy the upstream api is replaced by inert defaults: no stamp,
      // no dispatch, and primitives must not throw.
      if (context.isDestroyed()) return;
      // Every carrier is stamped in place before queueing, even with no
      // listeners. The raw assignments reproduce the native TypeErrors on
      // null/primitive/frozen receivers without hand-written message mapping.
      const carrier = event as { api?: unknown; context?: unknown; type?: string };
      carrier.api = self();
      carrier.context = context.find?.getGridOption('context');
      bus.dispatch(carrier.type as string, event);
    },
    findNext: () => context.find?.engine()?.next(),
    findPrevious: () => context.find?.engine()?.previous(),
    findGoTo: (match: unknown, force: unknown) => {
      if (typeof match === 'number') context.find?.engine()?.goTo(match, force === true);
    },
    findClearActive: () => context.find?.engine()?.clearActive(),
    findGetTotalMatches: () => context.find?.engine()?.totalMatches ?? 0,
    findGetActiveMatch: () => context.find?.engine()?.activeMatch,
    findGetNumMatches: (params: unknown) => {
      const engine = context.find?.engine();
      if (!engine) return 0;
      return engine.getNumMatches(asFindCellParams(params));
    },
    findGetParts: (params: unknown) => {
      const engine = context.find?.engine();
      if (!engine) return [];
      return engine.getParts(asFindCellValueParams(params));
    },
    findRefresh: () => context.find?.engine()?.refresh(true),
    setGridOption: (key: unknown, value: unknown) => context.find?.setGridOption(key, value),
    updateGridOptions: (options: unknown) => context.find?.updateGridOptions(options),
    getGridOption: (key: unknown) => context.find?.getGridOption(key),
    startBatchEdit: () => context.batch?.start(),
    commitBatchEdit: () => context.batch?.commit(),
    cancelBatchEdit: () => context.batch?.cancel(),
    isBatchEditing: () => context.batch?.isActive() ?? false,
    // v37 returns void on both success and refusal; the handle's boolean is
    // intentionally discarded so the wire contract cannot leak core internals.
    startEditingCell: (params: unknown) => {
      const target = asStartEditingTarget(params);
      if (!target) return;
      if (context.rowEdit?.enabled()) context.rowEdit.start(target);
      else context.getHandle()?.batch?.startEditingCell(target);
    },
    stopEditing: (cancel: unknown) => {
      if (context.rowEdit?.enabled()) context.rowEdit.stop(cancel === true);
      else context.getHandle()?.batch?.stopEditing(cancel === true);
    },
  } satisfies Record<string, (...args: unknown[]) => unknown>);
  return active;
}

export function createGridApi(context: ApiContext): CompatGridApi {
  let self!: CompatGridApi;
  const active = createActiveApi(context, () => self);
  self = new Proxy({} as CompatGridApi, {
    get(target, prop) {
      if (typeof prop === 'symbol') return undefined;
      const name = String(prop);
      if (PASS_THROUGH_PROPS.includes(name)) return undefined;
      // __proto__ is an accessor on Object.prototype, not a data method, so it
      // mirrors the ordinary object directly. Other prototype names resolve to
      // the native function itself; its reference stays stable on repeated reads.
      if (name === '__proto__') return Object.getPrototypeOf(target);
      const protocolMethod = Object.getOwnPropertyDescriptor(Object.prototype, name)?.value;
      if (typeof protocolMethod === 'function') return protocolMethod;
      const mapped = active[name];
      if (mapped) return mapped;
      return pendingHandler(name);
    },
    has(target, prop) {
      if (typeof prop === 'symbol') return Reflect.has(target, prop);
      const name = String(prop);
      // then/toJSON must stay invisible so await/JSON.stringify pass through.
      if (PASS_THROUGH_PROPS.includes(name)) return false;
      // Feature detection (`'destroy' in api`) must agree with the get trap:
      // every active and every known ledger name is a real member.
      if (name in active || KNOWN_API_METHODS.has(name)) return true;
      return Reflect.has(target, prop);
    },
  });
  return self;
}
