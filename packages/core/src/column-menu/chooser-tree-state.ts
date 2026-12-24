import {
  allGroupIds,
  buildOgChooserRows,
  collectLeafIds,
  planGroupVisibility,
  toggleAllVisibility,
} from '../engine/column-chooser';
import type {
  OgChooserNode,
  OgLeafLockSnapshot,
} from '../engine/column-chooser';
import type { OgColumnStateStore } from './column-state-store';
import type { OgColumnSeeder } from './column-seed';
import { reconcileExpandedGroups } from './chooser-expansion';

interface OgChooserModel {
  tree: readonly OgChooserNode[];
  liveTree: readonly OgChooserNode[];
  hasDefinitionGroups: boolean;
}

export function resolveChooserModel(
  defs: unknown,
  layout: unknown,
  seeder: OgColumnSeeder,
  resolveField?: (field: string) => string | undefined,
  order?: readonly string[],
): OgChooserModel {
  const fullTree = seeder.toChooserTree(defs);
  const hasDefinitionGroups = seeder.hasDefinitionGroups?.(defs)
    ?? allGroupIds(fullTree).length > 0;
  if (!Array.isArray(layout)) {
    const ordered = order && (seeder.orderChooserTree?.(fullTree, order) ?? orderChooserTree(fullTree, order));
    return { tree: ordered ?? fullTree, liveTree: fullTree, hasDefinitionGroups };
  }
  const layoutTree = seeder.toChooserLayoutTree?.(layout, defs, resolveField) ?? seeder.toChooserTree(layout);
  const activeLeaves = new Map<string, OgChooserNode>();
  const collect = (nodes: readonly OgChooserNode[]): void => {
    for (const node of nodes) {
      if (node.children !== undefined) collect(node.children);
      else activeLeaves.set(node.id, node);
    }
  };
  collect(fullTree);
  const project = (nodes: readonly OgChooserNode[]): OgChooserNode[] => {
    const out: OgChooserNode[] = [];
    for (const node of nodes) {
      if (node.children === undefined) {
        const leaf = activeLeaves.get(node.id);
        if (leaf) out.push(leaf);
        continue;
      }
      out.push({ ...node, children: project(node.children) });
    }
    return out;
  };
  return { tree: project(layoutTree), liveTree: fullTree, hasDefinitionGroups };
}

function orderChooserTree(tree: readonly OgChooserNode[], order: readonly string[]): OgChooserNode[] {
  const ranks = new Map(order.map((id, index) => [id, index]));
  const rank = (node: OgChooserNode): number => node.children
    ? Math.min(...node.children.map(rank))
    : ranks.get(node.id) ?? order.length;
  const sort = (nodes: readonly OgChooserNode[]): OgChooserNode[] => nodes
    .map(node => node.children === undefined ? node : { ...node, children: sort(node.children) })
    .sort((a, b) => rank(a) - rank(b));
  return sort(tree);
}

function refreshFrozenLeafLabels(
  frozen: readonly OgChooserNode[],
  current: readonly OgChooserNode[],
  changed: ReadonlySet<string>,
): OgChooserNode[] {
  const labels = new Map<string, string>();
  const locks = collectLeafLocks(current);
  const collect = (nodes: readonly OgChooserNode[]): void => {
    for (const node of nodes) {
      if (node.children === undefined) labels.set(node.id, node.label);
      else collect(node.children);
    }
  };
  collect(current);
  const refresh = (nodes: readonly OgChooserNode[]): OgChooserNode[] => nodes.map(node => {
    if (node.children === undefined) {
      const label = labels.get(node.id);
      const resolved = label === undefined ? { ...node } : { ...node, label };
      if (changed.has(node.id)) {
        if (locks.get(node.id) === true) resolved.lockVisible = true;
        else delete resolved.lockVisible;
      }
      return resolved;
    }
    return { ...node, children: refresh(node.children) };
  });
  return refresh(frozen);
}

function collectLeafLocks(nodes: readonly OgChooserNode[]): Map<string, boolean> {
  const locks = new Map<string, boolean>();
  const collect = (list: readonly OgChooserNode[]): void => {
    for (const node of list) {
      if (node.children === undefined) locks.set(node.id, node.lockVisible === true);
      else collect(node.children);
    }
  };
  collect(nodes);
  return locks;
}

export function createChooserTreeState(
  model: OgChooserModel,
  contractGroups: boolean,
  freezeLayoutLeaves: boolean,
  hidden: ReadonlySet<string> = new Set(),
): ChooserTreeState {
  const expanded = contractGroups ? new Set<string>() : new Set(allGroupIds(model.tree));
  return new ChooserTreeState(
    model.tree, expanded, contractGroups, freezeLayoutLeaves, model.hasDefinitionGroups, hidden,
  );
}

export class ChooserTreeState {
  private key: string;
  private readonly detachedHidden = new Map<string, boolean>();
  public groupLocks = new Map<string, OgLeafLockSnapshot>();
  public groupOverrides = new Map<string, { search: string; checked: boolean }>();

  constructor(
    public tree: readonly OgChooserNode[],
    public expanded: Set<string>,
    private readonly contractGroups: boolean,
    private readonly freezeLayoutLeaves: boolean,
    public hasDefinitionGroups: boolean,
    private lastHidden: ReadonlySet<string> = new Set(),
  ) {
    this.lastHidden = new Set(lastHidden);
    this.key = JSON.stringify(tree);
  }

  sync(
    next: readonly OgChooserNode[],
    hasDefinitionGroups: boolean,
    hidden: ReadonlySet<string> = this.lastHidden,
    liveTree: readonly OgChooserNode[] = next,
  ): boolean {
    this.hasDefinitionGroups = hasDefinitionGroups;
    const changedVisibility = new Set<string>();
    for (const id of new Set([...this.lastHidden, ...hidden])) {
      if (this.lastHidden.has(id) !== hidden.has(id)) changedVisibility.add(id);
    }
    const visibilityChanged = changedVisibility.size > 0;
    const changed = this.freezeLayoutLeaves
      ? this.refreshGroupLocks(liveTree, hidden)
      : new Set<string>();
    if (this.freezeLayoutLeaves) {
      const active = new Set(collectLeafIds(liveTree));
      for (const id of collectLeafIds(this.tree)) {
        if (!active.has(id) && !this.detachedHidden.has(id)) {
          this.detachedHidden.set(id, this.lastHidden.has(id));
        }
      }
    }
    this.lastHidden = new Set(hidden);
    const resolved = this.freezeLayoutLeaves
      ? refreshFrozenLeafLabels(this.tree, liveTree, changed)
      : next;
    const key = JSON.stringify(resolved);
    if (!this.freezeLayoutLeaves && key !== this.key) {
      this.groupOverrides = new Map();
    } else if (!this.freezeLayoutLeaves && visibilityChanged) {
      this.pruneVisibilityOverrides(changedVisibility);
    }
    if (key === this.key) return false;
    const previousTree = this.tree;
    this.expanded = reconcileExpandedGroups(
      previousTree, resolved, this.expanded, this.contractGroups,
    );
    this.tree = resolved;
    this.key = key;
    return true;
  }

  refreshSearch(store: OgColumnStateStore): {
    tree: readonly OgChooserNode[];
    groupLocks: Map<string, OgLeafLockSnapshot>;
    groupOverrides: Map<string, { search: string; checked: boolean }>;
  } {
    const live = this.selectAllTree(store);
    const resolved = this.freezeLayoutLeaves
      ? refreshFrozenLeafLabels(this.tree, live, new Set(collectLeafIds(live)))
      : live;
    const groupLocks = new Map<string, OgLeafLockSnapshot>();
    if (this.freezeLayoutLeaves) {
      const walk = (nodes: readonly OgChooserNode[]): void => {
        for (const node of nodes) {
          if (node.children === undefined) continue;
          groupLocks.set(node.id, collectLeafLocks([node]));
          walk(node.children);
        }
      };
      walk(resolved);
    }
    this.tree = resolved;
    this.key = JSON.stringify(resolved);
    this.groupLocks = groupLocks;
    this.groupOverrides = new Map();
    return { tree: this.tree, groupLocks, groupOverrides: this.groupOverrides };
  }

  private pruneVisibilityOverrides(changed: ReadonlySet<string>): void {
    const overrides = new Map(this.groupOverrides);
    const walk = (nodes: readonly OgChooserNode[]): void => {
      for (const node of nodes) {
        if (node.children === undefined) continue;
        if (collectLeafIds([node]).some(id => changed.has(id))) overrides.delete(node.id);
        walk(node.children);
      }
    };
    walk(this.tree);
    this.groupOverrides = overrides;
  }

  private refreshGroupLocks(
    next: readonly OgChooserNode[],
    hidden: ReadonlySet<string>,
  ): Set<string> {
    const live = collectLeafLocks(next);
    const frozen = collectLeafLocks(this.tree);
    const changed = new Set<string>();
    for (const [id] of live) {
      if (!this.detachedHidden.has(id)
        && frozen.has(id)
        && this.lastHidden.has(id) !== hidden.has(id)) changed.add(id);
    }
    if (!changed.size) return changed;
    const refreshed = new Map(this.groupLocks);
    const overrides = new Map(this.groupOverrides);
    const walk = (nodes: readonly OgChooserNode[]): void => {
      for (const node of nodes) {
        if (node.children === undefined) continue;
        const ids = collectLeafIds([node]);
        if (ids.some(id => changed.has(id))) {
          const locks = new Map<string, boolean>();
          for (const id of ids) {
            const liveLock = this.detachedHidden.has(id) ? undefined : live.get(id);
            locks.set(id, liveLock === undefined ? frozen.get(id) === true : liveLock);
          }
          refreshed.set(node.id, locks);
          overrides.delete(node.id);
        }
        walk(node.children);
      }
    };
    walk(this.tree);
    this.groupLocks = refreshed;
    this.groupOverrides = overrides;
    return changed;
  }

  displayHidden(hidden: ReadonlySet<string>): Set<string> {
    const display = new Set(hidden);
    for (const [id, wasHidden] of this.detachedHidden) {
      if (wasHidden) display.add(id);
      else display.delete(id);
    }
    return display;
  }

  toggleLeaf(store: OgColumnStateStore, id: string, visible: boolean): void {
    if (store.getSeed(id)?.lockVisible !== true) store.setColumnsVisible([id], visible, 'chooser');
  }

  selectAllTree(store: OgColumnStateStore): readonly OgChooserNode[] {
    const resolve = (nodes: readonly OgChooserNode[]): OgChooserNode[] => nodes.map(node => {
      if (node.children !== undefined) return { ...node, children: resolve(node.children) };
      const seed = this.detachedHidden.has(node.id) ? undefined : store.getSeed(node.id);
      const locked = seed ? seed.lockVisible === true : node.lockVisible === true;
      if (locked === (node.lockVisible === true)) return node;
      return locked
        ? { ...node, lockVisible: true }
        : { id: node.id, label: node.label };
    });
    return resolve(this.tree);
  }

  setExpanded(expanded: Set<string>): void {
    this.expanded = expanded;
    this.groupOverrides = new Map();
  }

  toggleAll(store: OgColumnStateStore, search: string): void {
    this.groupOverrides = new Map();
    const display = this.displayHidden(store.getHidden());
    const next = toggleAllVisibility(this.selectAllTree(store), display, search);
    this.applyHidden(store, next, display);
  }

  toggleGroup(store: OgColumnStateStore, groupId: string, search: string): void {
    const display = this.displayHidden(store.getHidden());
    const manual = this.groupOverrides.get(groupId);
    const direction = manual?.search === search ? manual.checked : undefined;
    const { next, reveal } = planGroupVisibility(
      this.tree, display, groupId, search,
      this.groupLocks.get(groupId), this.selectAllTree(store), direction,
    );
    const noopSearch = search !== '' && next.size === display.size
      && [...next].every(id => display.has(id));
    if (this.freezeLayoutLeaves || noopSearch) {
      const checked = buildOgChooserRows(this.tree, {
        hidden: display, expanded: this.expanded, search,
      }, this.groupLocks, this.groupOverrides).find(row => row.group && row.id === groupId)?.checked ?? false;
      this.groupOverrides = new Map(this.groupOverrides);
      this.groupOverrides.set(groupId, { search, checked: noopSearch ? !checked : reveal });
    }
    this.applyHidden(store, next, display);
  }

  applyHidden(
    store: OgColumnStateStore,
    next: ReadonlySet<string>,
    display: ReadonlySet<string> = store.getHidden(),
  ): void {
    const capturedLocks = collectLeafLocks(this.tree);
    const show: string[] = [];
    const hide: string[] = [];
    for (const id of collectLeafIds(this.tree)) {
      const locked = this.detachedHidden.has(id)
        ? capturedLocks.get(id) === true
        : store.getSeed(id)?.lockVisible === true;
      if (locked) continue;
      if (display.has(id) === next.has(id)) continue;
      (next.has(id) ? hide : show).push(id);
    }
    if (show.length) store.setColumnsVisible(show, true, 'chooser');
    if (hide.length) store.setColumnsVisible(hide, false, 'chooser');
  }
}
