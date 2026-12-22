import type { CompatColDef } from '../types';

const NON_PRIMITIVE = Symbol('non-primitive');

export function sameValueZero(left: unknown, right: unknown): boolean {
  return left === right || (left !== left && right !== right);
}

export function snapshotDefinition(def: CompatColDef): Readonly<Record<string, unknown>> {
  const snapshot: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(def)) {
    if (value == null) continue;
    const nonPrimitive = typeof value === 'object' || typeof value === 'function';
    snapshot[key] = nonPrimitive ? NON_PRIMITIVE : value;
  }
  return snapshot;
}

export function sameDefinition(
  left: Readonly<Record<string, unknown>>,
  right: Readonly<Record<string, unknown>>,
): boolean {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every(key => Object.prototype.hasOwnProperty.call(right, key)
    && sameValueZero(left[key], right[key]));
}
