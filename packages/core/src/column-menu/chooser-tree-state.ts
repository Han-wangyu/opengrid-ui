import { allGroupIds, collectLeafIds } from '../engine/column-chooser';
import type { OgChooserNode } from '../engine/column-chooser';
import type { OgColumnStateStore } from './column-state-store';
import type { OgColumnSeeder } from './column-seed';

export function resolveChooserTree(
  defs: unknown,
  layout: unknown,
  seeder: OgColumnSeeder,
): readonly OgChooserNode[] {
  const fullTree = seeder.toChooserTree(defs);
  if (!Array.isArray(layout)) return fullTree;
  const activeLeaves = new Map<string, OgChooserNode>();
  const collect = (nodes: readonly OgChooserNode[]): void => {
    for (const node of nodes) {
      if (node.children?.length) collect(node.children);
      else activeLeaves.set(node.id, node);
    }
  };
  collect(fullTree);
  const project = (nodes: readonly OgChooserNode[]): OgChooserNode[] => {
    const out: OgChooserNode[] = [];
    for (const node of nodes) {
      if (!node.children?.length) {
        const leaf = activeLeaves.get(node.id);
        if (leaf) out.push(leaf);
        continue;
      }
      const children = project(node.children);
      if (children.length) out.push({ ...node, children });
    }
    return out;
  };
  return project(seeder.toChooserTree(layout));
}

export class ChooserTreeState {
  private key: string;

  constructor(
    public tree: readonly OgChooserNode[],
    public expanded: Set<string>,
    private readonly contractGroups: boolean,
  ) {
    this.key = JSON.stringify(tree);
  }

  sync(next: readonly OgChooserNode[]): boolean {
    const key = JSON.stringify(next);
    if (key === this.key) return false;
    const previousGroups = new Set(allGroupIds(this.tree));
    const groups = allGroupIds(next);
    const groupIds = new Set(groups);
    this.expanded = new Set([...this.expanded].filter(id => groupIds.has(id)));
    if (!this.contractGroups) {
      for (const id of groups) {
        if (!previousGroups.has(id)) this.expanded.add(id);
      }
    }
    this.tree = next;
    this.key = key;
    return true;
  }

  applyHidden(store: OgColumnStateStore, next: ReadonlySet<string>): void {
    const show: string[] = [];
    const hide: string[] = [];
    const hidden = store.getHidden();
    for (const id of collectLeafIds(this.tree)) {
      if (hidden.has(id) === next.has(id)) continue;
      (next.has(id) ? hide : show).push(id);
    }
    if (show.length) store.setColumnsVisible(show, true, 'chooser');
    if (hide.length) store.setColumnsVisible(hide, false, 'chooser');
  }
}
