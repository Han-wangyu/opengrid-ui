import { DEFAULT_WIDTH, type OgStateEntry } from '@opengrid-ui/core/column-menu';
import {
  allocateColumnId,
  allocateGroupId,
  collectColumnIdSets,
  fallbackColumnId,
  identityOf,
  type ColumnIdSession,
} from '../options/column-id';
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
  dfsOrder: number;
  leaves: string[];
  reusedLeaves: string[];
  group: boolean;
  reused?: boolean | undefined;
  children: ProjectedNode[];
  groupId?: string;
}

// Moving a leaf never changes its parent group. Each level is sorted by the
// earliest current-order descendant, and recursively leaf-free groups vanish.
export function projectColumnDefs(
  defs: unknown,
  order: readonly string[],
  states: ReadonlyMap<string, OgStateEntry> = new Map(),
  groupIds: ColumnGroupIdRegistry = createColumnGroupIdRegistry(),
  leafDefs: ReadonlyMap<string, unknown> = new Map(),
  columnIds?: ColumnIdSession,
  trackHistory = true,
): unknown {
  if (!Array.isArray(defs)) return defs;
  const list = defs as CompatColDef[];
  const { reservedIds, explicitColIds } = collectColumnIdSets(list);
  const fieldIds = columnIds?.begin(list);
  const positions = new Map(order.map((id, index) => [id, index]));
  const used = new Set<string>();
  let nextDfsOrder = 0;

  const walk = (
    items: readonly CompatColDef[],
    prefix: string,
    depth: number,
  ): ProjectedNode[] => {
    const nodes: ProjectedNode[] = [];
    items.forEach((value, index) => {
      if (!isRecord(value)) return;
      const def = value as CompatColDef;
      const dfsOrder = nextDfsOrder;
      nextDfsOrder += 1;
      if (Array.isArray(def.children)) {
        const groupId = allocateGroupId(def, used, reservedIds);
        const children = walk(def.children, fallbackColumnId(prefix, index), depth + 1);
        const lineage = JSON.stringify(['g', children.map(child => child.lineage).sort()]);
        let order = Number.MAX_SAFE_INTEGER;
        for (const child of children) order = Math.min(order, child.order);
        nodes.push({
          def, order, lineage, depth, dfsOrder,
          leaves: children.flatMap(child => child.leaves),
          reusedLeaves: children.flatMap(child => child.reusedLeaves),
          group: true, children,
          ...(groupId === undefined ? {} : { groupId }),
        });
        return;
      }
      const leafPosition = fieldIds?.leafIndex ?? 0;
      const id = allocateColumnId(def, index, prefix, used, reservedIds, explicitColIds, fieldIds);
      const matchedPrevious = fieldIds?.matches?.[leafPosition] ?? -1;
      const identity = identityOf(def);
      const hasExplicitId = identity.colId !== undefined;
      const reused = !fieldIds
        || (matchedPrevious >= 0 && fieldIds.previous[matchedPrevious]?.id === id)
        || ((identity.field === undefined || hasExplicitId) && groupIds.hasPreviousLeaf(id));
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
        dfsOrder,
        leaves: [id],
        reusedLeaves: reused ? [id] : [],
        group: false,
        children: [],
      });
    });
    return nodes;
  };

  const roots = walk(list, '', 0);
  if (fieldIds && trackHistory) columnIds?.commit(fieldIds);
  const occurrences = new Map<string, number>();
  const autoNodes: ProjectedNode[] = [];
  const candidates: ColumnGroupCandidate[] = [];
  const assignExplicitIds = (nodes: readonly ProjectedNode[]): void => {
    for (const node of nodes) {
      if (!node.group) continue;
      const identity = identityOf(node.def as CompatColDef);
      if (typeof identity.groupId !== 'string') {
        const source = identity.source as CompatColDef | undefined;
        const headerName = source ? source.headerName : node.def.headerName;
        const occurrence = occurrences.get(node.lineage) ?? 0;
        occurrences.set(node.lineage, occurrence + 1);
        autoNodes.push(node);
        candidates.push({
          key: `${node.lineage}#${occurrence}`,
          headerName: typeof headerName === 'string' ? headerName : undefined,
          headerSource: source ?? node.def,
          leaves: node.leaves,
          reusedLeaves: node.reusedLeaves,
          depth: node.depth,
          dfsOrder: node.dfsOrder,
        });
      }
      assignExplicitIds(node.children);
    }
  };
  assignExplicitIds(roots);
  const leafDepths: {
    leaves: string[]; reusedLeaves: string[]; depth: number; dfsOrder: number;
  }[] = [];
  let maxDefinitionDepth = 0;
  const collectLeafDepths = (nodes: readonly ProjectedNode[]): void => {
    for (const node of nodes) {
      if (node.group) {
        if (node.children.length === 0) {
          maxDefinitionDepth = Math.max(maxDefinitionDepth, node.depth + 1);
        } else if (node.children.every(child => !child.group)) {
          const leaves = node.children.flatMap(child => child.leaves);
          const reusedLeaves = node.reusedLeaves;
          const first = node.children[0];
          if (first && leaves[0] !== undefined) {
            leafDepths.push({ leaves, reusedLeaves, depth: node.depth + 1, dfsOrder: first.dfsOrder });
          }
          maxDefinitionDepth = Math.max(maxDefinitionDepth, node.depth + 1);
          continue;
        }
        collectLeafDepths(node.children);
      } else if (node.leaves[0] !== undefined) {
        leafDepths.push({
          leaves: [node.leaves[0]],
          reusedLeaves: node.reusedLeaves,
          depth: node.depth,
          dfsOrder: node.dfsOrder,
        });
        maxDefinitionDepth = Math.max(maxDefinitionDepth, node.depth);
      }
    }
  };
  collectLeafDepths(roots);
  const autoIds = groupIds.resolve(
    candidates,
    used,
    reservedIds,
    leafDepths.map(leaf => ({
      leaves: leaf.leaves,
      reusedLeaves: leaf.reusedLeaves,
      depth: leaf.depth,
      count: Math.max(0, maxDefinitionDepth - leaf.depth),
      dfsOrder: leaf.dfsOrder,
    })),
    trackHistory,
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
