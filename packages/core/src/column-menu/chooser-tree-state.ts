import {
  allGroupIds,
  collectLeafIds,
  toggleAllVisibility,
  toggleGroupVisibility,
} from '../engine/column-chooser';
import type { OgChooserNode } from '../engine/column-chooser';
import type { OgColumnStateStore } from './column-state-store';
import type { OgColumnSeeder } from './column-seed';

interface OgChooserModel {
  tree: readonly OgChooserNode[];
  hasDefinitionGroups: boolean;
}

export function resolveChooserModel(
  defs: unknown,
  layout: unknown,
  seeder: OgColumnSeeder,
): OgChooserModel {
  const fullTree = seeder.toChooserTree(defs);
  const hasDefinitionGroups = allGroupIds(fullTree).length > 0;
  if (!Array.isArray(layout)) return { tree: fullTree, hasDefinitionGroups };
  const layoutTree = seeder.toChooserLayoutTree?.(layout) ?? seeder.toChooserTree(layout);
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
  return { tree: project(layoutTree), hasDefinitionGroups };
}

function refreshFrozenLeafLabels(
  frozen: readonly OgChooserNode[],
  current: readonly OgChooserNode[],
): OgChooserNode[] {
  const labels = new Map<string, string>();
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
      return label === undefined ? node : { ...node, label };
    }
    return { ...node, children: refresh(node.children) };
  });
  return refresh(frozen);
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
  ): boolean {
    this.hasDefinitionGroups = hasDefinitionGroups;
    if (this.freezeLayoutLeaves) {
      const active = new Set(collectLeafIds(next));
      for (const id of collectLeafIds(this.tree)) {
        if (!active.has(id) && !this.detachedHidden.has(id)) {
          this.detachedHidden.set(id, this.lastHidden.has(id));
        }
      }
    }
    this.lastHidden = new Set(hidden);
    const resolved = this.freezeLayoutLeaves
      ? refreshFrozenLeafLabels(this.tree, next)
      : next;
    const key = JSON.stringify(resolved);
    if (key === this.key) return false;
    const previousGroups = new Set(allGroupIds(this.tree));
    const groups = allGroupIds(resolved);
    const groupIds = new Set(groups);
    this.expanded = new Set([...this.expanded].filter(id => groupIds.has(id)));
    if (!this.contractGroups) {
      for (const id of groups) {
        if (!previousGroups.has(id)) this.expanded.add(id);
      }
    }
    this.tree = resolved;
    this.key = key;
    return true;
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
      const seed = store.getSeed(node.id);
      const locked = seed ? seed.lockVisible === true : node.lockVisible === true;
      if (locked === (node.lockVisible === true)) return node;
      return locked
        ? { ...node, lockVisible: true }
        : { id: node.id, label: node.label };
    });
    return resolve(this.tree);
  }

  toggleAll(store: OgColumnStateStore, search: string): void {
    const display = this.displayHidden(store.getHidden());
    const next = toggleAllVisibility(this.selectAllTree(store), display, search);
    this.applyHidden(store, next, display);
  }

  toggleGroup(store: OgColumnStateStore, groupId: string, search: string): void {
    const display = this.displayHidden(store.getHidden());
    const next = toggleGroupVisibility(this.tree, display, groupId, search);
    this.applyHidden(store, next, display);
  }

  applyHidden(
    store: OgColumnStateStore,
    next: ReadonlySet<string>,
    display: ReadonlySet<string> = store.getHidden(),
  ): void {
    const show: string[] = [];
    const hide: string[] = [];
    for (const id of collectLeafIds(this.tree)) {
      if (store.getSeed(id)?.lockVisible === true) continue;
      if (display.has(id) === next.has(id)) continue;
      (next.has(id) ? hide : show).push(id);
    }
    if (show.length) store.setColumnsVisible(show, true, 'chooser');
    if (hide.length) store.setColumnsVisible(hide, false, 'chooser');
  }
}
