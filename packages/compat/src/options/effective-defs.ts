import { isRecord } from '../guards';
import type { CompatColDef, CompatGridOptions } from '../types';
import { identityOf, preserveColumnIdentity } from './column-id';

// Plain-object leaf properties merge recursively; defined own values win and
// explicit undefined falls through at each object level. Arrays, functions and
// class instances are values, not merge containers. Group nodes use
// defaultColGroupDef without this recursive merge.
function mergeNode(
  def: CompatColDef,
  defaults: { leaf: CompatColDef | undefined; group: CompatColDef | undefined },
  stack: WeakSet<object>,
): CompatColDef {
  if (stack.has(def)) return def;
  stack.add(def);
  try {
    const children = Array.isArray(def.children) ? def.children : undefined;
    if (children) {
      const { groupId: _defaultGroupId, ...groupDefaults } = defaults.group ?? {};
      const merged = {
        ...groupDefaults,
        ...def,
        children: children.map(child =>
          isRecord(child) ? mergeNode(child as CompatColDef, defaults, stack) : child),
      };
      return preserveColumnIdentity(merged, def);
    }
    if (!defaults.leaf) return def;
    const { children: _groupChildren, colId: _defaultColId, ...rawLeafDefaults } = defaults.leaf;
    const leafDefaults = Object.fromEntries(
      Object.entries(rawLeafDefaults).filter(([, value]) => value !== undefined),
    ) as CompatColDef;
    const definedOverrides = Object.fromEntries(
      Object.entries(def).filter(([, value]) => value !== undefined));
    const merged = { ...leafDefaults, ...definedOverrides } as Record<string, unknown>;
    for (const [key, ownValue] of Object.entries(def)) {
      const defaultValue = leafDefaults[key as keyof CompatColDef];
      if (ownValue === undefined || !isPlainObject(defaultValue) || !isPlainObject(ownValue)) continue;
      const mergeSeen = new WeakMap<object, WeakMap<object, Record<string, unknown>>>();
      merged[key] = mergeLeafObjects(defaultValue, ownValue, mergeSeen);
    }
    return preserveColumnIdentity(merged as CompatColDef, def);
  } finally {
    stack.delete(def);
  }
}

// Returns the effective column-definition tree: raw defs when neither default
// object is supplied, otherwise merged copies for the nodes they apply to.
// Non-object entries pass through unchanged so the createGrid assertion gate
// remains the single place malformed input is rejected.
export function resolveEffectiveColumnDefs(
  options: CompatGridOptions,
): readonly CompatColDef[] | undefined {
  const defs = options.columnDefs;
  if (!defs) return defs;
  const leaf = isRecord(options.defaultColDef) ? options.defaultColDef as CompatColDef : undefined;
  const group = isRecord(options.defaultColGroupDef)
    ? options.defaultColGroupDef as CompatColDef
    : undefined;
  if (!leaf && !group) return defs;
  const stack = new WeakSet<object>();
  return defs.map(def =>
    isRecord(def) ? mergeNode(def as CompatColDef, { leaf, group }, stack) : def);
}

type MergeSeen = WeakMap<object, WeakMap<object, Record<string, unknown>>>;

function mergeLeafObjects(
  defaults: Record<string, unknown>,
  overrides: Record<string, unknown>,
  seen: MergeSeen,
): Record<string, unknown> {
  const byOverride = seen.get(defaults) ?? new WeakMap<object, Record<string, unknown>>();
  seen.set(defaults, byOverride);
  const previous = byOverride.get(overrides);
  if (previous) return previous;
  const merged: Record<string, unknown> = {};
  byOverride.set(overrides, merged);
  for (const [key, defaultValue] of Object.entries(defaults)) {
    if (defaultValue !== undefined) merged[key] = defaultValue;
  }
  for (const [key, overrideValue] of Object.entries(overrides)) {
    if (overrideValue === undefined) continue;
    const defaultValue = defaults[key];
    merged[key] = isPlainObject(defaultValue) && isPlainObject(overrideValue)
      ? mergeLeafObjects(defaultValue, overrideValue, seen)
      : overrideValue;
  }
  return merged;
}

export function cloneColumnDefProperties(def: CompatColDef, stripUndefined = false): CompatColDef {
  const clone = { ...def } as Record<string, unknown>;
  for (const [key, value] of Object.entries(def)) {
    if (key !== 'children') {
      if (stripUndefined && value === undefined) delete clone[key];
      else clone[key] = clonePlainProperty(value, new WeakMap(), stripUndefined);
    }
  }
  return clone as CompatColDef;
}

function clonePlainProperty(
  value: unknown,
  seen: WeakMap<object, unknown>,
  stripUndefined = false,
): unknown {
  if (!isPlainObject(value)) return value;
  const previous = seen.get(value);
  if (previous !== undefined) return previous;
  const clone: Record<string, unknown> = {};
  seen.set(value, clone);
  try {
    for (const [key, child] of Object.entries(value)) {
      if (stripUndefined && child === undefined) continue;
      clone[key] = clonePlainProperty(child, seen, stripUndefined);
    }
    return clone;
  } finally {
    seen.delete(value);
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

type GroupPair = [CompatColDef, CompatColDef];
const previousGroupSources = new WeakMap<object, GroupPair[]>();

export function snapshotColumnDefs(defs: unknown, previous?: unknown): unknown {
  if (!Array.isArray(defs)) return defs;
  const seen = new WeakMap<object, unknown>();
  const groups: GroupPair[] = [];
  const snapshotNode = (value: unknown): unknown => {
    if (!isRecord(value)) return value;
    const def = value as CompatColDef;
    const previous = seen.get(def);
    if (previous !== undefined) return previous;
    const children = def.children;
    const isGroup = Array.isArray(children);
    const clone = isGroup ? { ...def } : cloneColumnDefProperties(def, true);
    seen.set(def, clone);
    preserveColumnIdentity(clone, def);
    if (isGroup) {
      groups.push([clone, def]);
      clone.children = children.map(child => snapshotNode(child) as CompatColDef);
    }
    seen.delete(def);
    return clone;
  };
  const roots = defs.map(snapshotNode) as CompatColDef[];
  let oldGroups = previousGroupSources.get(previous as object);
  for (const [clone, raw] of groups) {
    preserveColumnIdentity(clone, raw);
    if (oldGroups && identityOf(clone, true).groupId != null) {
      for (const group of oldGroups) identityOf(group[1], true);
      oldGroups = undefined;
    }
  }
  previousGroupSources.set(roots, groups);
  return roots;
}
