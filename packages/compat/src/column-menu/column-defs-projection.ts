import { allocateColumnId, collectColumnIdSets, fallbackColumnId } from '../options/column-id';
import { isRecord } from '../guards';
import type { CompatColDef } from '../types';

interface ProjectedNode {
  def: CompatColDef;
  order: number;
}

// Moving a leaf never changes its parent group. Each level is sorted by the
// earliest current-order descendant, and recursively leaf-free groups vanish.
export function projectColumnDefs(defs: unknown, order: readonly string[]): unknown {
  if (!Array.isArray(defs)) return defs;
  const list = defs as CompatColDef[];
  const { reservedIds, explicitColIds } = collectColumnIdSets(list);
  const positions = new Map(order.map((id, index) => [id, index]));
  const used = new Set<string>();

  const walk = (items: readonly CompatColDef[], prefix: string): ProjectedNode[] => {
    const nodes: ProjectedNode[] = [];
    items.forEach((value, index) => {
      if (!isRecord(value)) return;
      const def = value as CompatColDef;
      if (Array.isArray(def.children)) {
        const children = walk(def.children, fallbackColumnId(prefix, index));
        if (!children.length) return;
        let min = children[0]!.order;
        for (const child of children.slice(1)) min = Math.min(min, child.order);
        nodes.push({ def: { ...def, children: children.map(child => child.def) }, order: min });
        return;
      }
      const id = allocateColumnId(def, index, prefix, used, reservedIds, explicitColIds);
      nodes.push({ def, order: positions.get(id) ?? Number.MAX_SAFE_INTEGER });
    });
    return nodes.sort((a, b) => a.order - b.order);
  };

  return walk(list, '').map(node => node.def);
}
