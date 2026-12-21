import type { SortColumn } from '../engine/protocol';
import type { OgLeafSeed } from './column-seed';

function sameDefinitionValue(
  left: unknown,
  right: unknown,
  seen: WeakMap<object, WeakSet<object>>,
): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    // Fresh layout node objects re-anchor even when their values are equal.
    return left.every((value, index) => Object.is(value, right[index]));
  }
  if (!isPlainRecord(left) || !isPlainRecord(right)) return false;
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  let compared = seen.get(left);
  if (compared?.has(right)) return true;
  if (!compared) {
    compared = new WeakSet();
    seen.set(left, compared);
  }
  compared.add(right);
  return leftKeys.every(key => Object.prototype.hasOwnProperty.call(right, key)
    && sameDefinitionValue(left[key], right[key], seen));
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

const definitionSnapshots = new WeakMap<OgLeafSeed, unknown>();

function snapshotDefinition(value: unknown, seen = new WeakMap<object, unknown>()): unknown {
  if (!isPlainRecord(value)) return value;
  const existing = seen.get(value);
  if (existing !== undefined) return existing;
  const copy: Record<string, unknown> = {};
  seen.set(value, copy);
  for (const key of Object.keys(value)) copy[key] = snapshotDefinition(value[key], seen);
  return copy;
}

function rememberDefinitionSnapshot(seed: OgLeafSeed): void {
  if (!definitionSnapshots.has(seed)) definitionSnapshots.set(seed, snapshotDefinition(seed.def));
}

export function reconcileDefinitionCyclePositions(
  positions: Map<string, number>,
  seeds: readonly OgLeafSeed[],
  previousSeeds: ReadonlyMap<string, OgLeafSeed>,
): void {
  const active = new Map(seeds.map(seed => [seed.id, seed]));
  for (const id of [...positions.keys()]) {
    const seed = active.get(id);
    const previous = previousSeeds.get(id);
    const previousDefinition = previous && definitionSnapshots.has(previous)
      ? definitionSnapshots.get(previous)
      : previous?.def;
    if (!seed || seed.definitionSort !== undefined || !previous
      || !sameDefinitionValue(previousDefinition, seed.def, new WeakMap())) positions.delete(id);
  }
  for (const id of positions.keys()) {
    const seed = active.get(id);
    if (seed) rememberDefinitionSnapshot(seed);
  }
}

export function retainUserCyclePositions(
  positions: Map<string, number>,
  before: readonly SortColumn[],
  next: readonly SortColumn[],
  toggledId: string,
  multiSort: boolean | undefined,
  seeds: ReadonlyMap<string, OgLeafSeed>,
): void {
  if (!multiSort) {
    for (const id of [...positions.keys()]) {
      if (id !== toggledId) positions.delete(id);
    }
  } else {
    const nextIds = new Set(next.map(item => item.id));
    for (const item of before) {
      if (item.id !== toggledId && !nextIds.has(item.id)) positions.delete(item.id);
    }
  }
  for (const id of positions.keys()) {
    const seed = seeds.get(id);
    if (seed) rememberDefinitionSnapshot(seed);
  }
}
