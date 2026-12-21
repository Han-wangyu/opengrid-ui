import type { CompatColDef } from '../types';

interface ColumnIdentity {
  colId?: string | undefined;
  field?: string | undefined;
  source?: object | undefined;
}

interface FieldColumnRecord {
  id: string;
  field: string;
  colId: string | undefined;
  source: object | undefined;
  definition: Readonly<Record<string, unknown>>;
}

const mergedIdentities = new WeakMap<object, ColumnIdentity>();

export interface FieldIdAllocation {
  readonly previous: readonly FieldColumnRecord[];
  readonly claimed: Set<number>;
  readonly next: FieldColumnRecord[];
  readonly matches?: readonly number[] | undefined;
  leafIndex: number;
}

export interface ColumnIdSession {
  begin(defs?: readonly CompatColDef[]): FieldIdAllocation;
  commit(allocation: FieldIdAllocation): void;
  reset(): void;
}

function snapshotDefinition(def: CompatColDef): Readonly<Record<string, unknown>> {
  const snapshot: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(def)) {
    const primitive = value === null || (typeof value !== 'object' && typeof value !== 'function');
    if ((key !== 'colId' || value !== undefined) && primitive) snapshot[key] = value;
  }
  for (const key of ['colId', 'headerName'] as const) if (!Object.prototype.hasOwnProperty.call(def, key) && def[key] !== undefined) snapshot[key] = def[key];
  return snapshot;
}

function sameDefinition(
  left: Readonly<Record<string, unknown>>,
  right: Readonly<Record<string, unknown>>,
): boolean {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every(key => Object.prototype.hasOwnProperty.call(right, key)
    && Object.is(left[key], right[key]));
}

function eligible(record: FieldColumnRecord, field: string): boolean {
  return record.field === field && (record.colId === undefined || record.colId === field);
}

function availablePrevious(
  record: FieldColumnRecord,
  field: string,
  explicitColIds: ReadonlySet<string>,
  reservedIds: ReadonlySet<string>,
): boolean {
  return !explicitColIds.has(record.id) && (record.id === field || !reservedIds.has(record.id));
}

type MatchTier = 'source' | 'exact' | 'header';

function matchAtTier(
  previous: readonly FieldColumnRecord[],
  claimed: ReadonlySet<number>,
  field: string,
  source: object,
  definition: Readonly<Record<string, unknown>>,
  tier: MatchTier,
  isAvailable: (record: FieldColumnRecord) => boolean = () => true,
): number {
  const headerName = definition.headerName;
  const hasHeader = typeof headerName === 'string' && headerName !== '';
  for (const [index, record] of previous.entries()) {
    if (claimed.has(index) || !eligible(record, field) || !isAvailable(record)) continue;
    if (tier === 'source' && record.source === source) return index;
    if (tier === 'exact' && sameDefinition(record.definition, definition)) return index;
    if (tier === 'header' && hasHeader && record.definition.headerName === headerName) return index;
  }
  return -1;
}

function matchPrevious(
  previous: readonly FieldColumnRecord[],
  claimed: ReadonlySet<number>,
  field: string,
  source: object,
  definition: Readonly<Record<string, unknown>>,
): number {
  for (const tier of ['source', 'exact', 'header'] as const) {
    const match = matchAtTier(previous, claimed, field, source, definition, tier);
    if (match >= 0) return match;
  }
  const candidates = previous.flatMap((record, index) =>
    !claimed.has(index) && eligible(record, field) ? [index] : []);
  return candidates.length === 1 ? candidates[0]! : -1;
}

interface IncomingField {
  position: number;
  field: string;
  source: object;
  definition: Readonly<Record<string, unknown>>;
}

function planFieldMatches(
  previous: readonly FieldColumnRecord[],
  defs: readonly CompatColDef[],
): number[] {
  const claimed = new Set<number>();
  const matches: number[] = [];
  const incoming: IncomingField[] = [];
  const { reservedIds, explicitColIds } = collectColumnIdSets(defs);
  const isAvailable = (record: FieldColumnRecord): boolean =>
    availablePrevious(record, record.field, explicitColIds, reservedIds);
  const seen = new WeakSet<object>();
  const visit = (items: readonly CompatColDef[]): void => {
    for (const def of items) {
      if (typeof def !== 'object' || def === null || Array.isArray(def) || seen.has(def)) continue;
      seen.add(def);
      try {
        if (Array.isArray(def.children)) {
          visit(def.children);
          continue;
        }
        const identity = identityOf(def);
        const position = matches.length;
        matches.push(-1);
        if (identity.field === undefined || identity.colId !== undefined) continue;
        const source = identity.source ?? def;
        const definition = snapshotDefinition(source as CompatColDef);
        incoming.push({ position, field: identity.field, source, definition });
      } finally {
        seen.delete(def);
      }
    }
  };
  visit(defs);
  const assign = (entry: IncomingField, match: number): void => {
    matches[entry.position] = match;
    claimed.add(match);
  };
  for (const tier of ['source', 'exact', 'header'] as const) {
    for (const entry of incoming) {
      if (matches[entry.position]! >= 0) continue;
      const match = matchAtTier(
        previous, claimed, entry.field, entry.source, entry.definition, tier, isAvailable);
      if (match >= 0) assign(entry, match);
    }
  }
  const fields = new Set(incoming.map(entry => entry.field));
  for (const field of fields) {
    const entries = incoming.filter(entry => entry.field === field && matches[entry.position]! < 0);
    const candidates = previous.flatMap((record, index) =>
      !claimed.has(index) && eligible(record, field) && isAvailable(record) ? [index] : []);
    if (entries.length !== candidates.length) continue;
    entries.forEach((entry, index) => assign(entry, candidates[index]!));
  }
  return matches;
}

export function createColumnIdSession(): ColumnIdSession {
  let previous: readonly FieldColumnRecord[] = [];
  return {
    begin(defs) {
      return {
        previous,
        claimed: new Set(),
        next: [],
        ...(defs ? { matches: planFieldMatches(previous, defs) } : {}),
        leafIndex: 0,
      };
    },
    commit(allocation) {
      previous = allocation.next;
    },
    reset() {
      previous = [];
    },
  };
}

export function preserveColumnIdentity(effective: CompatColDef, raw: CompatColDef): CompatColDef {
  const identity = mergedIdentities.get(raw) ?? raw;
  mergedIdentities.set(effective, {
    colId: identity.colId,
    field: identity.field,
    source: identity.source ?? raw,
  });
  return effective;
}

export function identityOf(def: Pick<CompatColDef, 'colId' | 'field'>): ColumnIdentity {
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
  const allocation = session?.begin(list);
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
  def: CompatColDef,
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
  const field = identity.field;
  const source = identity.source ?? def;
  const definition = snapshotDefinition(source as CompatColDef);
  let id = base;
  let reused: string | undefined;
  let matchedPrevious = -1;
  const leafPosition = allocation?.leafIndex ?? 0;
  if (allocation) allocation.leafIndex += 1;
  if (field !== undefined && allocation && !explicit) {
    matchedPrevious = allocation.matches
      ? allocation.matches[leafPosition] ?? -1
      : matchPrevious(allocation.previous, allocation.claimed, field, source, definition);
    if (matchedPrevious >= 0) allocation.claimed.add(matchedPrevious);
    const previous = matchedPrevious >= 0 ? allocation.previous[matchedPrevious] : undefined;
    if (!explicit && previous && !used.has(previous.id) && !reserved.has(previous.id)) {
      id = previous.id;
      reused = previous.id;
    }
  }
  const protectedFromOtherFieldColumn = (candidate: string): boolean => {
    if (explicit || field === undefined || !allocation) return false;
    return allocation.previous.some((record, index) => {
      if (index === matchedPrevious || !eligible(record, field) || record.id !== candidate) return false;
      if (!allocation.matches) return allocation.claimed.has(index);
      return allocation.matches.some((match, position) =>
        position !== leafPosition && match === index);
    });
  };
  if (used.has(id)
    || (!explicit && explicitColIds.has(id))
    || (reused === undefined && protectedFromOtherFieldColumn(id))) {
    let suffix = 1;
    do {
      id = `${base}_${suffix}`;
      suffix += 1;
    } while (used.has(id) || reserved.has(id) || protectedFromOtherFieldColumn(id));
  }
  used.add(id);
  if (field !== undefined && allocation) {
    allocation.next.push({ id, field, colId: identity.colId, source, definition });
  }
  return id;
}
