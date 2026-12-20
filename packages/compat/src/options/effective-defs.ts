import { isRecord } from '../guards';
import type { CompatColDef, CompatGridOptions } from '../types';

// v37 applies defaultColDef to every leaf column with per-definition
// precedence: a defined own property on the ColDef (including false or null)
// wins, while an explicit undefined falls through to the default. Group nodes
// themselves; defaultColGroupDef is their separate carrier. The view is a
// shallow copy per node so user objects stay untouched and callback identity
// outside this resolution is unaffected.
function mergeNode(def: CompatColDef, defaults: CompatColDef, stack: WeakSet<object>): CompatColDef {
  if (stack.has(def)) return def;
  stack.add(def);
  try {
    const children = Array.isArray(def.children) ? def.children : undefined;
    if (children && children.length > 0) {
      return {
        ...def,
        children: children.map(child =>
          isRecord(child) ? mergeNode(child as CompatColDef, defaults, stack) : child),
      };
    }
    const { children: _groupChildren, ...leafDefaults } = defaults;
    const definedOverrides = Object.fromEntries(
      Object.entries(def).filter(([, value]) => value !== undefined));
    return { ...leafDefaults, ...definedOverrides };
  } finally {
    stack.delete(def);
  }
}

// Returns the effective column-definition tree: raw defs when no
// defaultColDef is supplied, otherwise merged copies for every leaf.
// Non-object entries pass through unchanged so the createGrid assertion gate
// remains the single place malformed input is rejected.
export function resolveEffectiveColumnDefs(
  options: CompatGridOptions,
): readonly CompatColDef[] | undefined {
  const defs = options.columnDefs;
  if (!defs) return defs;
  const defaults = isRecord(options.defaultColDef) ? options.defaultColDef as CompatColDef : undefined;
  if (!defaults) return defs;
  const stack = new WeakSet<object>();
  return defs.map(def =>
    isRecord(def) ? mergeNode(def as CompatColDef, defaults, stack) : def);
}
