import { isRecord } from '../guards';
import type { CompatColDef, CompatGridOptions } from '../types';
import { preserveColumnIdentity } from './column-id';

// v37 applies defaultColDef to every leaf column with per-definition
// precedence: a defined own property on the ColDef (including false or null)
// wins, while an explicit undefined falls through to the default.
// columnChooserParams additionally merges its defined entries per property.
// Group nodes themselves use defaultColGroupDef; defaultColDef is not applied
// to them. The view is a shallow copy per node so user objects stay untouched
// and callback identity outside this resolution is unaffected.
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
      const {
        children: _defaultChildren,
        groupId: _defaultGroupId,
        ...groupDefaults
      } = defaults.group ?? {};
      const definedOverrides = Object.fromEntries(
        Object.entries(def).filter(([, value]) => value !== undefined));
      return {
        ...groupDefaults,
        ...def,
        children: children.map(child =>
          isRecord(child) ? mergeNode(child as CompatColDef, defaults, stack) : child),
      };
    }
    if (!defaults.leaf) return def;
    const { children: _groupChildren, colId: _defaultColId, ...rawLeafDefaults } = defaults.leaf;
    const leafDefaults = Object.fromEntries(
      Object.entries(rawLeafDefaults).filter(([, value]) => value !== undefined),
    ) as CompatColDef;
    const definedOverrides = Object.fromEntries(
      Object.entries(def).filter(([, value]) => value !== undefined));
    const merged = { ...leafDefaults, ...definedOverrides } as CompatColDef;
    if (isRecord(leafDefaults.columnChooserParams) && isRecord(def.columnChooserParams)) {
      merged.columnChooserParams = {
        ...leafDefaults.columnChooserParams,
        ...Object.fromEntries(Object.entries(def.columnChooserParams)
          .filter(([, value]) => value !== undefined)),
      };
    }
    return preserveColumnIdentity(merged, def);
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

export function cloneColumnDefProperties(def: CompatColDef, stripUndefined = false): CompatColDef {
  const clone = { ...def } as Record<string, unknown>;
  for (const [key, value] of Object.entries(def)) {
    if (key !== 'children') {
      if (stripUndefined && value === undefined) delete clone[key];
      else clone[key] = clonePlainProperty(value, new WeakMap());
    }
  }
  return clone as CompatColDef;
}

function clonePlainProperty(value: unknown, seen: WeakMap<object, unknown>): unknown {
  if (!isPlainObject(value)) return value;
  const previous = seen.get(value);
  if (previous !== undefined) return previous;
  const clone: Record<string, unknown> = {};
  seen.set(value, clone);
  for (const [key, child] of Object.entries(value)) {
    clone[key] = clonePlainProperty(child, seen);
  }
  return clone;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function snapshotColumnDefs(defs: unknown): unknown {
  if (!Array.isArray(defs)) return defs;
  const seen = new WeakMap<object, unknown>();
  const snapshotNode = (value: unknown): unknown => {
    if (!isRecord(value)) return value;
    const def = value as CompatColDef;
    const previous = seen.get(def);
    if (previous !== undefined) return previous;
    const clone = Array.isArray(def.children)
      ? { ...def }
      : cloneColumnDefProperties(def, true);
    seen.set(def, clone);
    if (Array.isArray(def.children)) {
      clone.children = def.children.map(child => snapshotNode(child) as CompatColDef);
    }
    return preserveColumnIdentity(clone, def);
  };
  return defs.map(snapshotNode);
}
