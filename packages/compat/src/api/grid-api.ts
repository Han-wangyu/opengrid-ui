import type { GridHandle } from '@opengrid-ui/core';
import { emitApiDiagnostic } from '../diagnostics';
import { isExcludedKey } from '../exclusions';
import { ACTIVE_API_METHODS, KNOWN_API_METHODS } from '../manifest';
import type { CompatGridApi } from '../types';

export interface ApiContext {
  readonly gridId: string;
  getHandle(): GridHandle<Record<string, unknown>> | null;
  destroy(): void;
  isDestroyed(): boolean;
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
      throw new Error(`[opengrid/compat] GridApi.${name}() is categorically excluded (ADR 0056/0057)`);
    }
    if (!KNOWN_API_METHODS.has(name)) {
      throw new TypeError(`[opengrid/compat] GridApi.${name}() is not part of the AG Grid 37 API surface`);
    }
    if (!ACTIVE_API_METHODS.has(name)) emitApiDiagnostic(name);
    if (isReadName(name)) return emptyReadResult(name);
    // Mapped-pending write methods must never pretend the operation happened.
    throw new Error(pendingMessage(name, 'write'));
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

function pendingMessage(name: string, kind: 'read' | 'write'): string {
  return `[opengrid/compat] GridApi.${name}() is mapped-pending (${kind}); see docs/parity/api-ledger.md`;
}

// Event names use the DOM EventTarget contract, which matches the
// addEventListener/removeEventListener/dispatchEvent shape of the upstream api.
function createActiveApi(context: ApiContext): Record<string, (...args: unknown[]) => unknown> {
  const emitter = new EventTarget();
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
      if (typeof event === 'string') emitter.addEventListener(event, listener as EventListener);
    },
    removeEventListener: (event: unknown, listener: unknown) => {
      if (typeof event === 'string') emitter.removeEventListener(event, listener as EventListener);
    },
    dispatchEvent: (event: unknown) => (event instanceof Event ? emitter.dispatchEvent(event) : false),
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
