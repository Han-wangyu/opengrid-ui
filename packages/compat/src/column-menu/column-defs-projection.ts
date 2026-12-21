import { DEFAULT_WIDTH, type OgStateEntry } from '@opengrid-ui/core/column-menu';
import { allocateColumnId, collectColumnIdSets, fallbackColumnId } from '../options/column-id';
import { isRecord } from '../guards';
import { cloneColumnDefProperties } from '../options/effective-defs';
import type { CompatColDef } from '../types';
import {
  createColumnGroupIdRegistry,
  type ColumnGroupCandidate,
  type ColumnGroupIdRegistry,
} from './column-group-id-registry';

export { createColumnGroupIdRegistry } from './column-group-id-registry';
export type { ColumnGroupIdRegistry } from './column-group-id-registry';

interface ProjectedNode {
  def: Record<string, unknown>;
  order: number;
  lineage: string;
  depth: number;
  leaves: string[];
  group: boolean;
  children: ProjectedNode[];
  groupId?: string;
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
  leafDefs: ReadonlyMap<string, unknown> = new Map(),
): unknown {
  if (!Array.isArray(defs)) return defs;
  const list = defs as CompatColDef[];
  const { reservedIds, explicitColIds } = collectColumnIdSets(list);
  const reservedGroupIds = collectExplicitGroupIds(list);
  const positions = new Map(order.map((id, index) => [id, index]));
  const used = new Set<string>();
  const usedGroupIds = new Set<string>();

  const walk = (
    items: readonly CompatColDef[],
    prefix: string,
    depth: number,
  ): ProjectedNode[] => {
    const nodes: ProjectedNode[] = [];
    items.forEach((value, index) => {
      if (!isRecord(value)) return;
      const def = value as CompatColDef;
      if (Array.isArray(def.children)) {
        const children = walk(def.children, fallbackColumnId(prefix, index), depth + 1);
        const lineage = JSON.stringify(['g', children.map(child => child.lineage).sort()]);
        let order = Number.MAX_SAFE_INTEGER;
        for (const child of children) order = Math.min(order, child.order);
        nodes.push({
          def, order, lineage, depth,
          leaves: children.flatMap(child => child.leaves),
          group: true, children,
        });
        return;
      }
      const id = allocateColumnId(def, index, prefix, used, reservedIds, explicitColIds);
      const state = states.get(id);
      const hidden = state ? state.hidden === true : def.hide === true;
      const pinned = state ? state.pin ?? null
        : def.pinned === 'left' || def.pinned === 'right' ? def.pinned : null;
      const sort = state ? state.sort : def.sort;
      const seedDef = leafDefs.get(id);
      const sourceDef = isRecord(seedDef) ? seedDef : def;
      const materialized: Record<string, unknown> = {
        ...cloneColumnDefProperties(sourceDef),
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
        depth,
        leaves: [id],
        group: false,
        children: [],
      });
    });
    return nodes;
  };

  const roots = walk(list, '', 0);
  const occurrences = new Map<string, number>();
  const autoNodes: ProjectedNode[] = [];
  const candidates: ColumnGroupCandidate[] = [];
  const assignExplicitIds = (nodes: readonly ProjectedNode[]): void => {
    for (const node of nodes) {
      if (!node.group) continue;
      if (typeof node.def.groupId === 'string') {
        node.groupId = explicitGroupId(node.def.groupId, usedGroupIds, reservedGroupIds);
      } else {
        const occurrence = occurrences.get(node.lineage) ?? 0;
        occurrences.set(node.lineage, occurrence + 1);
        autoNodes.push(node);
        candidates.push({
          key: `${node.lineage}#${occurrence}`,
          headerName: typeof node.def.headerName === 'string' ? node.def.headerName : undefined,
          leaves: node.leaves,
          depth: node.depth,
        });
      }
      assignExplicitIds(node.children);
    }
  };
  assignExplicitIds(roots);
  const leafDepths: { id: string; depth: number }[] = [];
  let maxDefinitionDepth = 0;
  const collectLeafDepths = (nodes: readonly ProjectedNode[]): void => {
    for (const node of nodes) {
      if (node.group) {
        if (node.children.length === 0) maxDefinitionDepth = Math.max(maxDefinitionDepth, node.depth + 1);
        collectLeafDepths(node.children);
      } else if (node.leaves[0] !== undefined) {
        leafDepths.push({ id: node.leaves[0], depth: node.depth });
        maxDefinitionDepth = Math.max(maxDefinitionDepth, node.depth);
      }
    }
  };
  collectLeafDepths(roots);
  const autoIds = groupIds.resolve(
    candidates,
    usedGroupIds,
    reservedGroupIds,
    leafDepths.map(leaf => ({
      id: leaf.id,
      depth: leaf.depth,
      count: Math.max(0, maxDefinitionDepth - leaf.depth),
    })),
  );
  autoNodes.forEach((node, index) => {
    const id = autoIds[index];
    if (id !== undefined) node.groupId = id;
  });

  const render = (nodes: readonly ProjectedNode[]): Record<string, unknown>[] =>
    [...nodes].sort((a, b) => a.order - b.order).flatMap((node) => {
      if (!node.group) return [node.def];
      const children = render(node.children);
      if (!children.length) return [];
      return [{
        ...cloneColumnDefProperties(node.def as CompatColDef),
        groupId: node.groupId,
        children,
      }];
    });
  return render(roots);
}
