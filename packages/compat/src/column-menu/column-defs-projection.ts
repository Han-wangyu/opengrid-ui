import { DEFAULT_WIDTH, type OgStateEntry } from '@opengrid-ui/core/column-menu';
import { allocateColumnId, collectColumnIdSets, fallbackColumnId } from '../options/column-id';
import { isRecord } from '../guards';
import type { CompatColDef } from '../types';

interface ProjectedNode {
  def: Record<string, unknown>;
  order: number;
  lineage: string;
  group: boolean;
  children: ProjectedNode[];
  groupId?: string;
}

export interface ColumnGroupIdRegistry {
  reset(): void;
  resolve(
    lineage: string,
    occurrence: number,
    used: Set<string>,
    reserved: ReadonlySet<string>,
  ): string;
}

export function createColumnGroupIdRegistry(): ColumnGroupIdRegistry {
  const assigned = new Map<string, string>();
  let next = 0;
  return {
    reset() {
      assigned.clear();
      next = 0;
    },
    resolve(lineage, occurrence, used, reserved) {
      const key = `${lineage}#${occurrence}`;
      const previous = assigned.get(key);
      if (previous !== undefined && !used.has(previous) && !reserved.has(previous)) {
        used.add(previous);
        return previous;
      }
      let id = String(next);
      do {
        id = String(next++);
      } while (used.has(id) || reserved.has(id));
      assigned.set(key, id);
      used.add(id);
      return id;
    },
  };
}

function collectExplicitGroupIds(defs: readonly CompatColDef[]): Set<string> {
  const ids = new Set<string>();
  const visited = new WeakSet<object>();
  const visit = (def: CompatColDef): void => {
    if (!isRecord(def) || visited.has(def)) return;
    visited.add(def);
    if (!Array.isArray(def.children)) return;
    if (typeof def.groupId === 'string') ids.add(def.groupId);
    def.children.forEach(child => visit(child as CompatColDef));
  };
  defs.forEach(visit);
  return ids;
}

function explicitGroupId(
  base: string,
  used: Set<string>,
  reserved: ReadonlySet<string>,
): string {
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

// Moving a leaf never changes its parent group. Each level is sorted by the
// earliest current-order descendant, and recursively leaf-free groups vanish.
export function projectColumnDefs(
  defs: unknown,
  order: readonly string[],
  states: ReadonlyMap<string, OgStateEntry> = new Map(),
  groupIds: ColumnGroupIdRegistry = createColumnGroupIdRegistry(),
): unknown {
  if (!Array.isArray(defs)) return defs;
  const list = defs as CompatColDef[];
  const { reservedIds, explicitColIds } = collectColumnIdSets(list);
  const reservedGroupIds = collectExplicitGroupIds(list);
  const positions = new Map(order.map((id, index) => [id, index]));
  const used = new Set<string>();
  const usedGroupIds = new Set<string>();

  const walk = (items: readonly CompatColDef[], prefix: string): ProjectedNode[] => {
    const nodes: ProjectedNode[] = [];
    items.forEach((value, index) => {
      if (!isRecord(value)) return;
      const def = value as CompatColDef;
      if (Array.isArray(def.children)) {
        const children = walk(def.children, fallbackColumnId(prefix, index));
        const lineage = JSON.stringify(['g', children.map(child => child.lineage).sort()]);
        let order = Number.MAX_SAFE_INTEGER;
        for (const child of children) order = Math.min(order, child.order);
        nodes.push({ def, order, lineage, group: true, children });
        return;
      }
      const id = allocateColumnId(def, index, prefix, used, reservedIds, explicitColIds);
      const state = states.get(id);
      const hidden = state ? state.hidden === true : def.hide === true;
      const pinned = state ? state.pin ?? null
        : def.pinned === 'left' || def.pinned === 'right' ? def.pinned : null;
      const sort = state ? state.sort : def.sort;
      const materialized: Record<string, unknown> = {
        ...def,
        colId: id,
        width: state?.width ?? (typeof def.width === 'number' ? def.width : DEFAULT_WIDTH),
        pinned,
        hide: hidden ? true : undefined,
        sort: sort ? { direction: sort, type: 'default' } : null,
        sortIndex: state ? state.sortIndex ?? null : def.sortIndex ?? null,
      };
      nodes.push({
        def: materialized,
        order: positions.get(id) ?? Number.MAX_SAFE_INTEGER,
        lineage: JSON.stringify(['l', id]),
        group: false,
        children: [],
      });
    });
    return nodes;
  };

  const roots = walk(list, '');
  const occurrences = new Map<string, number>();
  const assignGroupIds = (nodes: readonly ProjectedNode[]): void => {
    for (const node of nodes) {
      if (!node.group) continue;
      const occurrence = occurrences.get(node.lineage) ?? 0;
      occurrences.set(node.lineage, occurrence + 1);
      node.groupId = typeof node.def.groupId === 'string'
        ? explicitGroupId(node.def.groupId, usedGroupIds, reservedGroupIds)
        : groupIds.resolve(node.lineage, occurrence, usedGroupIds, reservedGroupIds);
      assignGroupIds(node.children);
    }
  };
  assignGroupIds(roots);

  const render = (nodes: readonly ProjectedNode[]): Record<string, unknown>[] =>
    [...nodes].sort((a, b) => a.order - b.order).flatMap((node) => {
      if (!node.group) return [node.def];
      const children = render(node.children);
      if (!children.length) return [];
      return [{ ...node.def, groupId: node.groupId, children }];
    });
  return render(roots);
}
