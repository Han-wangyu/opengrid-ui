import type { CompatColDef } from '../types';

interface ColumnIdentity {
  colId?: string | undefined;
  field?: string | undefined;
}

const mergedIdentities = new WeakMap<object, ColumnIdentity>();

export interface FieldIdAllocation {
  readonly previous: ReadonlyMap<string, readonly string[]>;
  readonly occurrences: Map<string, number>;
  readonly next: Map<string, string[]>;
}

export interface ColumnIdSession {
  begin(): FieldIdAllocation;
  commit(allocation: FieldIdAllocation): void;
  reset(): void;
}

export function createColumnIdSession(): ColumnIdSession {
  let previous: ReadonlyMap<string, readonly string[]> = new Map();
  return {
    begin() {
      return { previous, occurrences: new Map(), next: new Map() };
    },
    commit(allocation) {
      previous = allocation.next;
    },
    reset() {
      previous = new Map();
    },
  };
}

export function preserveColumnIdentity(effective: CompatColDef, raw: CompatColDef): CompatColDef {
  const identity = mergedIdentities.get(raw) ?? raw;
  mergedIdentities.set(effective, { colId: identity.colId, field: identity.field });
  return effective;
}

function identityOf(def: Pick<CompatColDef, 'colId' | 'field'>): ColumnIdentity {
  return mergedIdentities.get(def) ?? def;
}

// Single source of truth for synthetic column identity: the rendered grid
// (options/columns.ts) and the find model (find/find-model.ts) must never
// disagree about a column's id.
export function fallbackColumnId(prefix: string, index: number): string {
  return prefix ? `${prefix}-${index}` : `og-col-${index}`;
}

export function columnId(def: Pick<CompatColDef, 'colId' | 'field'>, index: number, prefix = ''): string {
  const identity = identityOf(def);
  return identity.colId ?? identity.field ?? fallbackColumnId(prefix, index);
}

export function collectColumnIdSets(defs: readonly CompatColDef[]): {
  reservedIds: Set<string>;
  explicitColIds: Set<string>;
} {
  const reservedIds = new Set<string>();
  const explicitColIds = new Set<string>();
  const visited = new WeakSet<object>();
  const visit = (def: CompatColDef): void => {
    if (typeof def !== 'object' || def === null || visited.has(def)) return;
    visited.add(def);
    if (Array.isArray(def.children)) {
      if (typeof def.groupId === 'string') {
        explicitColIds.add(def.groupId);
        reservedIds.add(def.groupId);
      }
      def.children.forEach(visit);
      return;
    }
    const identity = identityOf(def);
    if (identity.colId !== undefined) {
      explicitColIds.add(identity.colId);
      reservedIds.add(identity.colId);
    } else if (identity.field !== undefined) {
      reservedIds.add(identity.field);
    }
  };
  defs.forEach(visit);
  return { reservedIds, explicitColIds };
}

export function findColumnDefById(
  defs: readonly CompatColDef[] | undefined,
  columnId: string,
  session?: ColumnIdSession,
): CompatColDef | undefined {
  const list = defs ?? [];
  const used = new Set<string>();
  const { reservedIds, explicitColIds } = collectColumnIdSets(list);
  const allocation = session?.begin();
  const seen = new WeakSet<object>();
  const walk = (items: readonly CompatColDef[], prefix: string): CompatColDef | undefined => {
    for (const [index, def] of items.entries()) {
      if (typeof def !== 'object' || def === null || seen.has(def)) continue;
      seen.add(def);
      try {
        if (Array.isArray(def.children)) {
          allocateGroupId(def, used, reservedIds);
          const found = walk(def.children, fallbackColumnId(prefix, index));
          if (found) return found;
          continue;
        }
        if (allocateColumnId(def, index, prefix, used, reservedIds, explicitColIds, allocation) === columnId) return def;
      } finally {
        seen.delete(def);
      }
    }
    return undefined;
  };
  return walk(list, '');
}

export function allocateGroupId(
  def: { groupId?: unknown },
  used: Set<string>,
  reserved: ReadonlySet<string>,
): string | undefined {
  const base = def.groupId;
  if (typeof base !== 'string') return undefined;
  let id = base;
  if (used.has(id)) {
    let suffix = 1;
    do {
      id = `${base}_${suffix++}`;
    } while (used.has(id) || reserved.has(id));
  }
  used.add(id);
  return id;
}

export function allocateColumnId(
  def: Pick<CompatColDef, 'colId' | 'field'>,
  index: number,
  prefix: string,
  used: Set<string>,
  reserved: ReadonlySet<string>,
  explicitColIds: ReadonlySet<string>,
  allocation?: FieldIdAllocation,
): string {
  const identity = identityOf(def);
  const base = columnId(def, index, prefix);
  const explicit = identity.colId !== undefined;
  const field = explicit ? undefined : identity.field;
  let id = base;
  if (field !== undefined && allocation) {
    const occurrence = allocation.occurrences.get(field) ?? 0;
    allocation.occurrences.set(field, occurrence + 1);
    const previous = allocation.previous.get(field)?.[occurrence];
    if (previous !== undefined && !used.has(previous) && !reserved.has(previous)) id = previous;
  }
  if (used.has(id) || (!explicit && explicitColIds.has(id))) {
    let suffix = 1;
    do {
      id = `${base}_${suffix}`;
      suffix += 1;
    } while (used.has(id) || reserved.has(id));
  }
  used.add(id);
  if (field !== undefined && allocation) {
    const ids = allocation.next.get(field) ?? [];
    ids.push(id);
    allocation.next.set(field, ids);
  }
  return id;
}
