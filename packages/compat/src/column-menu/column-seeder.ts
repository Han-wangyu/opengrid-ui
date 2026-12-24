import type { OgChooserNode } from '@opengrid-ui/core';
import type { OgColumnSeeder, OgLeafSeed } from '@opengrid-ui/core/column-menu';
import { isRecord, resolveKeys } from '@opengrid-ui/core/column-menu';
import {
  allocateColumnId,
  allocateGroupId,
  collectColumnIdSets,
  columnId,
  fallbackColumnId,
  identityOf,
  preserveColumnIdentity,
  type ColumnIdSession,
  type FieldIdAllocation,
} from '../options/column-id';
import { resolveHeaderName } from '../options/header-name';
import type { CompatColDef } from '../types';

function hasDefinitionGroups(defs: unknown): boolean {
  return Array.isArray(defs) && defs.some(def => isRecord(def) &&
    (Array.isArray(def.children) || hasDefinitionGroups(def.children)));
}

type OrderedNode = OgChooserNode & { children?: OrderedNode[] };

export function orderChooserTree(
  tree: readonly OgChooserNode[], order: readonly string[],
): OgChooserNode[] {
  const paths = new Map<string, { groups: OgChooserNode[]; leaf: OgChooserNode }>();
  const originalIds = new Set<string>();
  const walk = (nodes: readonly OgChooserNode[], groups: OgChooserNode[]): void => {
    for (const node of nodes) {
      originalIds.add(node.id);
      if (node.children) walk(node.children, [...groups, node]);
      else paths.set(node.id, { groups, leaf: node });
    }
  };
  walk(tree, []);
  const queued = new Set(order);
  const keys = [...order];
  for (const id of paths.keys()) if (!queued.has(id)) keys.push(id);
  const out: OrderedNode[] = [];
  const previous: OgChooserNode[] = [];
  const outputs: OrderedNode[] = [];
  const occurrences = new Map<OgChooserNode, number>();
  const created = new Map<OgChooserNode, OrderedNode[]>();
  const generated = new Set<string>();
  const seen = new Set<string>();
  let previousDepth = 0;
  for (const id of keys) {
    const path = paths.get(id);
    if (!path || seen.has(id)) continue;
    seen.add(id);
    let siblings = out;
    let reuse = true;
    path.groups.forEach((definition, depth) => {
      let group = reuse && depth < previousDepth && previous[depth] === definition
        ? outputs[depth] : undefined;
      if (!group) {
        const occurrence = occurrences.get(definition) ?? 0;
        occurrences.set(definition, occurrence + 1);
        let groupId = definition.id;
        if (occurrence) {
          let suffix = occurrence;
          do { groupId = `${definition.id}#${suffix}`; suffix += 1; }
          while (originalIds.has(groupId) || generated.has(groupId));
          generated.add(groupId);
        }
        group = { ...definition, id: groupId, children: [] };
        created.set(definition, [...(created.get(definition) ?? []), group]);
        siblings.push(group);
        reuse = false;
      }
      previous[depth] = definition;
      outputs[depth] = group;
      siblings = group.children!;
    });
    siblings.push(path.leaf as OrderedNode);
    previousDepth = path.groups.length;
  }
  for (const [definition, groups] of created) {
    if (groups.length > 1) {
      for (const group of groups) {
        group.splitFragment = true;
        group.fragmentFamily = definition.id;
      }
    }
  }
  return out;
}

function pinOf(value: CompatColDef['pinned']): 'left' | 'right' | undefined {
  if (value === true) return 'left';
  if (value === 'left' || value === 'right') return value;
  return undefined;
}

function sortDirection(value: unknown): 'asc' | 'desc' | undefined {
  if (value === 'asc' || value === 'desc') return value;
  return undefined;
}

// Maps the dialect column-definition tree onto the neutral leaf descriptors
// the core column-menu feature consumes. DFS id resolution mirrors
// options/column-id so the state store, chooser tree and rendered grid never
// disagree on ids.
export function createCompatColumnSeeder(
  columnIds?: ColumnIdSession,
  trackHistory = true,
): OgColumnSeeder {
  function collectLeaves(
    defs: unknown,
    prefix = '',
    usedIds = new Set<string>(),
    reservedIds?: ReadonlySet<string>,
    explicitColIds?: ReadonlySet<string>,
    allocation?: FieldIdAllocation,
  ): OgLeafSeed[] {
    const ownsAllocation = allocation === undefined;
    const list = Array.isArray(defs) ? (defs as CompatColDef[]) : [];
    const activeAllocation = allocation ?? columnIds?.begin(list);
    const sets = reservedIds === undefined || explicitColIds === undefined
      ? collectColumnIdSets(list)
      : undefined;
    const allReservedIds = reservedIds ?? sets!.reservedIds;
    const allExplicitColIds = explicitColIds ?? sets!.explicitColIds;
    const out: OgLeafSeed[] = [];
    list.forEach((def, index) => {
      const children = Array.isArray(def.children) ? def.children : undefined;
      if (children) {
        allocateGroupId(def, usedIds, allReservedIds);
        out.push(...collectLeaves(children, fallbackColumnId(prefix, index), usedIds, allReservedIds, allExplicitColIds, activeAllocation));
        return;
      }
      const id = allocateColumnId(def, index, prefix, usedIds, allReservedIds, allExplicitColIds, activeAllocation);
      const pin = pinOf((def.pinned !== undefined ? def.pinned : def.initialPinned) as CompatColDef['pinned']);
      const resetPin = pinOf(def.pinned ?? def.initialPinned);
      const sort = def.sort === null
        ? undefined
        : sortDirection(def.sort) ?? sortDirection(def.initialSort);
      const resetSort = sortDirection(def.sort ?? def.initialSort)
        ?? (def.sort !== undefined && def.sort !== null ? null : undefined);
      const resetHidden = (def.hide ?? def.initialHide) === true;
      const sortIndex = def.sortIndex !== undefined ? def.sortIndex : def.initialSortIndex;
      const definitionSort = def.sort === undefined ? undefined : sortDirection(def.sort) ?? null;
      const definitionPin = def.pinned === undefined ? undefined : pinOf(def.pinned) ?? null;
      out.push({
        id,
        label: resolveHeaderName(def),
        def: preserveColumnIdentity({ ...def }, def),
        hidden: def.hide === undefined ? def.initialHide === true : def.hide === true,
        resetHidden,
        ...(typeof def.hide === 'boolean' || def.hide === null
          ? { definitionHidden: def.hide === true }
          : {}),
        ...(definitionPin !== undefined ? { definitionPin } : {}),
        ...(typeof def.width === 'number' ? { width: def.width } : {}),
        ...(typeof def.initialWidth === 'number' ? { initialWidth: def.initialWidth } : {}),
        ...(typeof def.minWidth === 'number' ? { minWidth: def.minWidth } : {}),
        ...(typeof def.maxWidth === 'number' ? { maxWidth: def.maxWidth } : {}),
        ...(pin ? { pin } : {}),
        ...(resetPin ? { resetPin } : {}),
        ...(sort ? { sort } : {}),
        ...(resetSort !== undefined ? { resetSort } : {}),
        ...(typeof sortIndex === 'number' || sortIndex === null ? { sortIndex } : {}),
        ...(definitionSort !== undefined ? { definitionSort } : {}),
        ...(typeof def.sortIndex === 'number' || def.sortIndex === null
          ? { definitionSortIndex: def.sortIndex }
          : {}),
        ...(Array.isArray(def.sortingOrder) ? { sortingOrder: def.sortingOrder } : {}),
        sortable: def.sortable !== false,
        lockVisible: def.lockVisible === true,
        movable: def.suppressMovable !== true
          && def.lockPosition !== true
          && def.lockPosition !== 'left'
          && def.lockPosition !== 'right',
        pinnable: def.lockPinned !== true,
        autoSize: def.suppressAutoSize !== true,
        menuButtonSuppressed: def.suppressHeaderMenuButton === true,
        contextMenuSuppressed: def.suppressHeaderContextMenu === true,
        ...(def.columnChooserParams !== undefined
          ? { chooserParams: def.columnChooserParams }
          : {}),
      });
    });
    if (ownsAllocation && activeAllocation && trackHistory) columnIds?.commit(activeAllocation);
    return out;
  }

  function toChooserTree(
    defs: unknown,
    prefix = '',
    preserveEmptyGroups = false,
    usedIds = new Set<string>(),
    reservedIds?: ReadonlySet<string>,
    explicitColIds?: ReadonlySet<string>,
    fieldIds?: ReadonlyMap<string, string>,
    knownIds?: ReadonlySet<string>,
    resolveField?: (field: string) => string | undefined,
    allocation?: FieldIdAllocation,
  ): OgChooserNode[] {
    const ownsAllocation = allocation === undefined;
    const list = Array.isArray(defs) ? (defs as CompatColDef[]) : [];
    const activeAllocation = preserveEmptyGroups
      ? allocation
      : allocation ?? columnIds?.begin(list);
    const sets = reservedIds === undefined || explicitColIds === undefined
      ? collectColumnIdSets(list)
      : undefined;
    const allReservedIds = reservedIds ?? sets!.reservedIds;
    const allExplicitColIds = explicitColIds ?? sets!.explicitColIds;
    const out: OgChooserNode[] = [];
    list.forEach((def, index) => {
      const isGroup = Array.isArray(def.children);
      if (isGroup) allocateGroupId(def, usedIds, allReservedIds);
      const children = isGroup
        ? toChooserTree(def.children, fallbackColumnId(prefix, index), preserveEmptyGroups, usedIds, allReservedIds, allExplicitColIds, fieldIds, knownIds, resolveField, activeAllocation)
        : undefined;
      if (children && !preserveEmptyGroups && children.length === 0) return;
      let id = isGroup
        ? fallbackColumnId(prefix, index)
        : preserveEmptyGroups
          ? columnId(def, index, prefix)
          : allocateColumnId(def, index, prefix, usedIds, allReservedIds, allExplicitColIds, activeAllocation);
      if (!isGroup && preserveEmptyGroups && knownIds) {
        const key = typeof def.colId === 'string' && def.colId !== ''
          ? def.colId
          : typeof def.field === 'string' ? def.field : undefined;
        if (key === undefined) return;
        const resolved = knownIds.has(key) ? key : key !== ''
          ? resolveField?.(key) ?? fieldIds?.get(key)
          : undefined;
        if (resolved === undefined) return;
        id = resolved;
      }
      const label = resolveHeaderName(def);
      const groupId = identityOf(def).groupId;
      const lockVisible = children === undefined && def.lockVisible === true
        ? { lockVisible: true as const }
        : {};
      out.push(children !== undefined
        ? { id, label, children, ...(groupId === undefined ? {} : { groupId }) }
        : { id, label, ...lockVisible });
    });
    if (ownsAllocation && activeAllocation && !preserveEmptyGroups && trackHistory) {
      columnIds?.commit(activeAllocation);
    }
    return out;
  }

  return {
    collectLeaves,
    toChooserTree,
    orderChooserTree,
    toChooserLayoutTree(defs, columnDefs, resolveField) {
      let fieldIds: Map<string, string> | undefined;
      let knownIds: Set<string> | undefined;
      if (columnDefs !== undefined) {
        knownIds = new Set<string>();
        const leaves = collectLeaves(columnDefs);
        for (const leaf of leaves) knownIds.add(leaf.id);
        if (resolveField === undefined) {
          fieldIds = new Map<string, string>();
          for (const leaf of leaves) {
            const field = isRecord(leaf.def) ? leaf.def.field : undefined;
            if (typeof field === 'string' && field && !fieldIds.has(field)) fieldIds.set(field, leaf.id);
          }
        }
      }
      return toChooserTree(defs, '', true, new Set(), undefined, undefined, fieldIds, knownIds, resolveField);
    },
    hasDefinitionGroups,
    // colKey accepts a string id or a column-shaped object; anything else is
    // an unresolvable key rather than a thrown contract error.
    resolveKey(value: unknown): string | undefined {
      if (typeof value === 'string') return value;
      if (isRecord(value)) {
        if (typeof value.getColId === 'function') return String(value.getColId());
        if (typeof value.getId === 'function') return String(value.getId());
        if (typeof value.colId === 'string') return value.colId;
      }
      return undefined;
    },
  };
}

// Stateless: a single shared instance serves every grid and the api layer.
export const compatColumnSeeder = createCompatColumnSeeder();

export function resolveCompatColKey(value: unknown): string | undefined {
  return compatColumnSeeder.resolveKey(value);
}

export function resolveCompatColKeys(values: unknown): string[] {
  return resolveKeys(compatColumnSeeder, values);
}
