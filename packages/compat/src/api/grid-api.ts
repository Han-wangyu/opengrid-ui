import type { GridHandle } from '@opengrid-ui/core';
import { emitApiDiagnostic } from '../diagnostics';
import { ACTIVE_API_METHODS, KNOWN_API_METHODS } from '../manifest';
import type { CompatGridApi } from '../types';

export interface ApiContext {
  readonly gridId: string;
  getHandle(): GridHandle<Record<string, unknown>> | null;
  destroy(): void;
  isDestroyed(): boolean;
}

const READ_PREFIXES = ['get', 'is', 'forEach'];
const EXCLUDED_PATTERN = /licen|watermark/i;

// Probe names that host tooling and loggers access without intending a call.
const PASS_THROUGH_PROPS = new Set(['then', 'toJSON']);

// Object.prototype names must behave like those of an ordinary object:
// loggers do String(api), libraries call valueOf/hasOwnProperty, and the
// dynamic branch would otherwise hand back a throwing function for each.
const OBJECT_PROTOCOL_METHODS = new Set(
  Object.getOwnPropertyNames(Object.prototype)
    .filter((name) => name !== 'constructor' && typeof Object.getOwnPropertyDescriptor(Object.prototype, name)?.value === 'function'),
);

function objectProtocolMethod(name: string): (...args: unknown[]) => unknown {
  const method = Object.getOwnPropertyDescriptor(Object.prototype, name)?.value as (...args: unknown[]) => unknown;
  return function protocolFallback(this: unknown, ...args: unknown[]) {
    return Reflect.apply(method, this, args);
  };
}

function isReadName(name: string): boolean {
  return READ_PREFIXES.some((prefix) => name.startsWith(prefix));
}

function emptyReadResult(name: string): unknown {
  if (name.startsWith('is')) return false;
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
    get(_target, prop) {
      if (typeof prop === 'symbol') return undefined;
      const name = String(prop);
      if (PASS_THROUGH_PROPS.has(name)) return undefined;
      if (name === 'constructor') return Object;
      if (OBJECT_PROTOCOL_METHODS.has(name)) return objectProtocolMethod(name);
      const mapped = active[name];
      if (mapped) return mapped;
      return (...args: unknown[]) => {
        if (EXCLUDED_PATTERN.test(name)) {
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
    },
  });
}
