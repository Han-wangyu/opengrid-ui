import type { CompatColDef } from '../types';

// Single source of truth for synthetic column identity: the rendered grid
// (options/columns.ts) and the find model (find/find-model.ts) must never
// disagree about a column's id.
export function fallbackColumnId(prefix: string, index: number): string {
  return prefix ? `${prefix}-${index}` : `og-col-${index}`;
}

export function columnId(def: Pick<CompatColDef, 'colId' | 'field'>, index: number, prefix = ''): string {
  return def.colId ?? def.field ?? fallbackColumnId(prefix, index);
}

export function collectExplicitColumnIds(
  defs: readonly CompatColDef[],
  reserved: Set<string> = new Set(),
): Set<string> {
  const visited = new WeakSet<object>();
  const visit = (def: CompatColDef): void => {
    if (typeof def !== 'object' || def === null || visited.has(def)) return;
    visited.add(def);
    if (Array.isArray(def.children)) {
      def.children.forEach(visit);
      return;
    }
    const id = def.colId ?? def.field;
    if (id !== undefined) reserved.add(id);
  };
  defs.forEach(visit);
  return reserved;
}

export function findColumnDefById(
  defs: readonly CompatColDef[] | undefined,
  columnId: string,
): CompatColDef | undefined {
  const list = defs ?? [];
  const used = new Set<string>();
  const reserved = collectExplicitColumnIds(list);
  const seen = new WeakSet<object>();
  const walk = (items: readonly CompatColDef[], prefix: string): CompatColDef | undefined => {
    for (const [index, def] of items.entries()) {
      if (typeof def !== 'object' || def === null || seen.has(def)) continue;
      seen.add(def);
      try {
        if (Array.isArray(def.children)) {
          const found = walk(def.children, fallbackColumnId(prefix, index));
          if (found) return found;
          continue;
        }
        if (allocateColumnId(def, index, prefix, used, reserved) === columnId) return def;
      } finally {
        seen.delete(def);
      }
    }
    return undefined;
  };
  return walk(list, '');
}

export function allocateColumnId(
  def: Pick<CompatColDef, 'colId' | 'field'>,
  index: number,
  prefix: string,
  used: Set<string>,
  reserved: ReadonlySet<string> = used,
): string {
  const base = columnId(def, index, prefix);
  let id = base;
  if (used.has(id)) {
    let suffix = 1;
    do {
      id = `${base}_${suffix}`;
      suffix += 1;
    } while (used.has(id) || reserved.has(id));
  }
  used.add(id);
  return id;
}
