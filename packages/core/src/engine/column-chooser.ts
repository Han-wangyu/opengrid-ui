// Framework-agnostic column chooser tree engine. Turns the neutral column
// tree plus visibility/search/expansion state into render-ready rows, and
// offers pure set operations for the visibility and expansion toggles.

export interface OgChooserNode {
  id: string;
  label: string;
  groupId?: string;
  splitFragment?: true;
  fragmentFamily?: string;
  lockVisible?: true;
  children?: readonly OgChooserNode[];
}

export interface OgChooserRow {
  id: string;
  label: string;
  level: number;
  group: boolean;
  expanded: boolean;
  // Leaf: its own visibility. Group: true only when every unlocked leaf is visible.
  checked: boolean;
  indeterminate: boolean;
  visibilityLocked?: true;
}

export interface OgChooserState {
  hidden: ReadonlySet<string>;
  expanded: ReadonlySet<string>;
  search: string;
}

export type OgChooserTriState = 'all' | 'none' | 'mixed';

export function collectLeafIds(nodes: readonly OgChooserNode[]): string[] {
  const ids: string[] = [];
  const walk = (list: readonly OgChooserNode[]): void => {
    for (const node of list) {
      if (node.children !== undefined) walk(node.children);
      else ids.push(node.id);
    }
  };
  walk(nodes);
  return ids;
}

export type OgLeafLockSnapshot = ReadonlyMap<string, boolean>;
export type OgGroupLockSnapshots = ReadonlyMap<string, OgLeafLockSnapshot>;
export type OgGroupOverrides = ReadonlyMap<string, { search: string; checked: boolean }>;

function actionableLeafIds(
  nodes: readonly OgChooserNode[],
  locks?: OgLeafLockSnapshot,
  includeLocked = false,
): string[] {
  const ids: string[] = [];
  const walk = (list: readonly OgChooserNode[]): void => {
    for (const node of list) {
      if (node.children !== undefined) walk(node.children);
      else if (includeLocked || !(locks?.get(node.id) ?? (node.lockVisible === true))) {
        ids.push(node.id);
      }
    }
  };
  walk(nodes);
  return ids;
}

function allLeavesHidden(
  node: OgChooserNode,
  hidden: ReadonlySet<string>,
  search: string,
  wholeSubtree: boolean,
  locks?: OgLeafLockSnapshot,
): {
  checked: boolean;
  indeterminate: boolean;
} {
  const leaves = wholeSubtree
    ? actionableLeafIds([node], locks)
    : matchingLeafIds([node], search, locks);
  const visibleCount = leaves.filter(id => !hidden.has(id)).length;
  return {
    checked: leaves.length > 0 && visibleCount === leaves.length,
    indeterminate: visibleCount > 0 && visibleCount < leaves.length,
  };
}

function matchingLeafIds(
  nodes: readonly OgChooserNode[],
  search: string,
  locks?: OgLeafLockSnapshot,
  includeLocked = false,
): string[] {
  const query = search.toLowerCase();
  if (!query) return actionableLeafIds(nodes, locks, includeLocked);
  const ids: string[] = [];
  for (const node of nodes) {
    if (node.label.toLowerCase().includes(query)) {
      ids.push(...actionableLeafIds([node], locks, includeLocked));
    } else if (node.children !== undefined) {
      ids.push(...matchingLeafIds(node.children, query, locks, includeLocked));
    }
  }
  return ids;
}

export function triState(
  nodes: readonly OgChooserNode[],
  hidden: ReadonlySet<string>,
  search = '',
): OgChooserTriState {
  const leaves = matchingLeafIds(nodes, search);
  const visible = leaves.filter(id => !hidden.has(id)).length;
  if (visible === 0) return 'none';
  return visible === leaves.length ? 'all' : 'mixed';
}

interface FilterResult {
  keep: boolean;
  selfMatch: boolean;
}

// A row survives the search when its own label matches or a descendant does.
// Self-matched groups keep their whole subtree when expanded; search never
// changes the expansion state itself.
function filterNode(node: OgChooserNode, query: string): FilterResult {
  const selfMatch = node.label.toLowerCase().includes(query);
  if (node.children === undefined) return { keep: selfMatch, selfMatch };
  let childMatch = false;
  for (const child of node.children) {
    if (filterNode(child, query).keep) childMatch = true;
  }
  return { keep: selfMatch || childMatch, selfMatch };
}

export function buildOgChooserRows(
  tree: readonly OgChooserNode[],
  state: OgChooserState,
  groupLocks?: OgGroupLockSnapshots,
  groupOverrides?: OgGroupOverrides,
): OgChooserRow[] {
  const query = state.search.toLowerCase();
  const rows: OgChooserRow[] = [];
  // ancestorBypass only ever flips true while a search is active: a group
  // whose own label matched keeps its whole subtree. At rest every group's
  // expansion is decided solely by state.expanded, so collapsed nested groups
  // stay collapsed even when an ancestor group is open.
  const walk = (nodes: readonly OgChooserNode[], level: number, ancestorBypass: boolean): void => {
    for (const node of nodes) {
      const group = node.children !== undefined;
      const result = query
        ? filterNode(node, query)
        : { keep: true, selfMatch: false };
      if (!result.keep && !ancestorBypass) continue;
      const bypass = ancestorBypass || result.selfMatch;
      const expanded = group && state.expanded.has(node.id);
      const locks = group ? groupLocks?.get(node.id) : undefined;
      const groupFlags = group ? allLeavesHidden(
        node, state.hidden, state.search, bypass, locks,
      ) : undefined;
      const override = group ? groupOverrides?.get(node.id) : undefined;
      const flags = group
        ? override?.search === state.search
          ? { checked: override.checked, indeterminate: false }
          : groupFlags!
        : { checked: !state.hidden.has(node.id), indeterminate: false };
      const visibilityLocked = !group
        ? node.lockVisible === true
        : actionableLeafIds([node], locks).length === 0;
      rows.push({
        id: node.id, label: node.label, level, group, expanded,
        checked: flags.checked, indeterminate: flags.indeterminate,
        ...(visibilityLocked ? { visibilityLocked: true as const } : {}),
      });
      if (group && expanded) walk(node.children!, level + 1, query ? bypass : false);
    }
  };
  walk(tree, 0, false);
  return rows;
}

export function toggleLeafVisibility(
  hidden: ReadonlySet<string>,
  id: string,
  visible: boolean,
): Set<string> {
  const next = new Set(hidden);
  if (visible) next.delete(id);
  else next.add(id);
  return next;
}

// Group toggles act on every unlocked leaf under the group. A checked group
// hides those leaves; an unchecked or indeterminate group reveals them.
export function planGroupVisibility(
  tree: readonly OgChooserNode[],
  hidden: ReadonlySet<string>,
  groupId: string,
  search = '',
  locks?: OgLeafLockSnapshot,
  targetTree?: readonly OgChooserNode[],
  directionChecked?: boolean,
): { next: Set<string>; reveal: boolean } {
  const query = search.toLowerCase();
  const find = (
    nodes: readonly OgChooserNode[],
    ancestorMatched: boolean,
  ): { node: OgChooserNode; wholeSubtree: boolean } | undefined => {
    for (const node of nodes) {
      const matched = ancestorMatched || node.label.toLowerCase().includes(query);
      if (node.id === groupId) return { node, wholeSubtree: matched };
      if (node.children) {
        const hit = find(node.children, matched);
        if (hit) return hit;
      }
    }
    return undefined;
  };
  const found = find(tree, false);
  if (!found || found.node.children === undefined) {
    return { next: new Set(hidden), reveal: true };
  }
  const { node: group, wholeSubtree } = found;
  const leaves = wholeSubtree ? actionableLeafIds([group], locks) : matchingLeafIds([group], search, locks);
  const directionLeaves = leaves.length > 0
    ? leaves
    : wholeSubtree
      ? collectLeafIds([group])
      : matchingLeafIds([group], search, locks, true);
  const target = targetTree === undefined ? found : find(targetTree, false) ?? found;
  const targetGroup = target.node;
  const targets = wholeSubtree
    ? actionableLeafIds([targetGroup])
    : matchingLeafIds([targetGroup], search);
  // Native tri-state checkbox semantics: a checked group (all leaves visible)
  // unchecks to hide everything; an unchecked or indeterminate group checks
  // and reveals every leaf.
  const reveal = directionChecked === undefined
    ? !directionLeaves.every(id => !hidden.has(id))
    : !directionChecked;
  const next = new Set(hidden);
  for (const id of targets) {
    if (reveal) next.delete(id);
    else next.add(id);
  }
  return { next, reveal };
}

export function toggleGroupVisibility(
  tree: readonly OgChooserNode[],
  hidden: ReadonlySet<string>,
  groupId: string,
  search = '',
  locks?: OgLeafLockSnapshot,
  targetTree?: readonly OgChooserNode[],
): Set<string> {
  return planGroupVisibility(tree, hidden, groupId, search, locks, targetTree).next;
}

export function toggleAllVisibility(
  tree: readonly OgChooserNode[],
  hidden: ReadonlySet<string>,
  search = '',
): Set<string> {
  const next = new Set(hidden);
  const reveal = triState(tree, hidden, search) !== 'all';
  for (const id of matchingLeafIds(tree, search)) {
    if (reveal) next.delete(id);
    else next.add(id);
  }
  return next;
}

export function toggleExpansion(expanded: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(expanded);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

export function allGroupIds(tree: readonly OgChooserNode[]): string[] {
  const ids: string[] = [];
  for (const node of tree) {
    if (node.children !== undefined) {
      ids.push(node.id);
      ids.push(...allGroupIds(node.children));
    }
  }
  return ids;
}
