import type { GridHandle } from '@opengrid-ui/core';
import { emitApiDiagnostic } from '../diagnostics';
import { isExcludedKey } from '../exclusions';
import { isRecord } from '../guards';
import type { EmitGridEvent } from '../find/find-controller';
import type { FindEngine } from '../find/find-engine';
import type {
  CompatFindCellParams,
  CompatFindCellValueParams,
} from '../find/find-types';
import { ACTIVE_API_METHODS, KNOWN_API_METHODS } from '../manifest';
import type { CompatGridApi, CompatRow } from '../types';

export interface FindApiBridge {
  engine(): FindEngine<CompatRow> | null;
  setGridOption(name: unknown, value: unknown): void;
  updateGridOptions(options: unknown): void;
  getGridOption(name: unknown): unknown;
}

export interface ApiContext {
  readonly gridId: string;
  getHandle(): GridHandle<Record<string, unknown>> | null;
  destroy(): void;
  isDestroyed(): boolean;
  readonly registerEmitter?: (emit: EmitGridEvent) => void;
  readonly registerTeardown?: (fn: () => void) => void;
  readonly find?: FindApiBridge;
}

function asFindCellParams(value: unknown): CompatFindCellParams {
  if (!isRecord(value) || !('node' in value) || !('column' in value)) {
    throw new TypeError('[opengrid/compat] findGetNumMatches params required');
  }
  return value as unknown as CompatFindCellParams;
}

function asFindCellValueParams(value: unknown): CompatFindCellValueParams {
  if (!isRecord(value) || !('node' in value) || !('column' in value) || !('value' in value)) {
    throw new TypeError('[opengrid/compat] findGetParts params required');
  }
  return value as unknown as CompatFindCellValueParams;
}

const READ_PREFIXES = ['get', 'is', 'forEach'];
// v37 also exposes module-prefixed reads (paginationGetCurrentPage,
// paginationIsLastPageFound, findGetActiveMatch, ...): the read segment sits
// behind a camelCase module prefix instead of leading the name. Every embedded
// Get/Is method on the v37 GridApi surface is a read; no write method carries
// such a segment.
const EMBEDDED_READ_SEGMENT = /(Get|Is)[A-Z]/;
const EMBEDDED_BOOLEAN_SEGMENT = /Is[A-Z]/;
// Probe names that host tooling and loggers access without intending a call.
const PASS_THROUGH_PROPS = new Set(['then', 'toJSON']);

// Object.prototype names must behave like those of an ordinary object:
// loggers do String(api), libraries call valueOf/hasOwnProperty, and the
// dynamic branch would otherwise hand back a throwing function for each.
const OBJECT_PROTOCOL_METHODS = new Set(
  Object.getOwnPropertyNames(Object.prototype)
    .filter((name) => name !== 'constructor' && typeof Object.getOwnPropertyDescriptor(Object.prototype, name)?.value === 'function'),
);

// Built once so repeated reads return the same reference (api.toString ===
// api.toString); the wrapper resolves `this` at call time, so one entry is
// shared safely by every proxy.
const OBJECT_PROTOCOL_FALLBACKS = new Map<string, (...args: unknown[]) => unknown>();
for (const name of OBJECT_PROTOCOL_METHODS) {
  const method = Object.getOwnPropertyDescriptor(Object.prototype, name)?.value as (...args: unknown[]) => unknown;
  OBJECT_PROTOCOL_FALLBACKS.set(name, function protocolFallback(this: unknown, ...args: unknown[]) {
    return Reflect.apply(method, this, args);
  });
}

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
      throw new Error(`[opengrid/compat] GridApi.${name}() is categorically excluded`);
    }
    if (!KNOWN_API_METHODS.has(name)) {
      throw new TypeError(`[opengrid/compat] GridApi.${name}() is not part of the AG Grid 37 API surface`);
    }
    if (!ACTIVE_API_METHODS.has(name)) emitApiDiagnostic(name);
    if (isReadName(name)) return emptyReadResult(name);
    // Mapped-pending write methods must never pretend the operation happened.
    throw new Error(`[opengrid/compat] GridApi.${name}() mapped-pending`);
  };
  if (KNOWN_API_METHODS.has(name)) PENDING_HANDLERS.set(name, handler);
  return handler;
}

function isReadName(name: string): boolean {
  return READ_PREFIXES.some((prefix) => name.startsWith(prefix))
    || EMBEDDED_READ_SEGMENT.test(name);
}

function emptyReadResult(name: string): unknown {
  if (name.startsWith('is') || EMBEDDED_BOOLEAN_SEGMENT.test(name)) return false;
  // forEach* reads are iteration callbacks; a no-op iteration returns nothing.
  return undefined;
}

// Event names use the DOM EventTarget contract, which matches the
// addEventListener/removeEventListener/dispatchEvent shape of the upstream api.
function createActiveApi(context: ApiContext): Record<string, (...args: unknown[]) => unknown> {
  // Released on destroy so post-destroy add/dispatch are silent and the
  // listener closures (which capture grid rows through callbacks) can be GC'd.
  let emitter: EventTarget | null = new EventTarget();
  context.registerTeardown?.(() => { emitter = null; });
  // Each user listener gets one guard wrapper, shared across event types. The
  // guard matters for an in-dispatch destroy: DOM dispatch continues through
  // the remaining listeners of the current event after listener N calls
  // api.destroy(), and upstream ApiEventService would have torn its bus down,
  // so listeners N+1 must observe the destroyed grid and stay silent.
  const wrappers = new WeakMap<EventListener, EventListener>();
  const wrapListener = (listener: EventListener): EventListener => {
    const existing = wrappers.get(listener);
    if (existing) return existing;
    const wrapper: EventListener = (domEvent: Event) => {
      if (context.isDestroyed() || !emitter) return;
      listener(domEvent);
    };
    wrappers.set(listener, wrapper);
    return wrapper;
  };
  context.registerEmitter?.((type: string, props: Record<string, unknown>): boolean => {
    // A destroyed grid keeps no listener contract: upstream ApiEventService
    // tears its listeners down on destroy, so late events must not resurrect.
    if (context.isDestroyed() || !emitter) return false;
    const event = new Event(type);
    // Event.type is a read-only accessor; assigning it via Object.assign throws
    // in strict mode, so the carrier props exclude the type tag.
    const { type: _type, ...rest } = props;
    Object.assign(event, rest);
    return emitter.dispatchEvent(event);
  });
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
      if (typeof event !== 'string' || typeof listener !== 'function' || !emitter) return;
      emitter.addEventListener(event, wrapListener(listener as EventListener));
    },
    removeEventListener: (event: unknown, listener: unknown) => {
      if (typeof event !== 'string' || typeof listener !== 'function' || !emitter) return;
      const wrapper = wrappers.get(listener as EventListener);
      if (wrapper) emitter.removeEventListener(event, wrapper);
    },
    dispatchEvent: (event: unknown) => (
      event instanceof Event && emitter ? emitter.dispatchEvent(event) : false
    ),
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
  } satisfies Record<string, (...args: unknown[]) => unknown>);
  return active;
}

export function createGridApi(context: ApiContext): CompatGridApi {
  const active = createActiveApi(context);
  return new Proxy({} as CompatGridApi, {
    get(target, prop) {
      if (typeof prop === 'symbol') return undefined;
      const name = String(prop);
      if (PASS_THROUGH_PROPS.has(name)) return undefined;
      if (name === 'constructor') return Object;
      // __proto__ is an accessor on Object.prototype, not a callable value, so
      // it never enters OBJECT_PROTOCOL_FALLBACKS; mirror the ordinary object.
      if (name === '__proto__') return Object.getPrototypeOf(target);
      const protocolFallback = OBJECT_PROTOCOL_FALLBACKS.get(name);
      if (protocolFallback) return protocolFallback;
      const mapped = active[name];
      if (mapped) return mapped;
      return pendingHandler(name);
    },
    has(target, prop) {
      if (typeof prop === 'symbol') return Reflect.has(target, prop);
      const name = String(prop);
      // then/toJSON must stay invisible so await/JSON.stringify pass through.
      if (PASS_THROUGH_PROPS.has(name)) return false;
      // Feature detection (`'destroy' in api`) must agree with the get trap:
      // every active and every known ledger name is a real member.
      if (name in active || KNOWN_API_METHODS.has(name)) return true;
      return Reflect.has(target, prop);
    },
  });
}
