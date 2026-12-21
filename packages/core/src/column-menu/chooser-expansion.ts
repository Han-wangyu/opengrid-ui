import { collectLeafIds } from '../engine/column-chooser';
import type { OgChooserNode } from '../engine/column-chooser';

interface GroupInfo {
  id: string;
  label: string;
  definitionId?: string;
  leaves: string;
}

function collectGroups(nodes: readonly OgChooserNode[]): GroupInfo[] {
  const groups: GroupInfo[] = [];
  const walk = (list: readonly OgChooserNode[]): void => {
    for (const node of list) {
      if (node.children === undefined) continue;
      groups.push({
        id: node.id,
        label: node.label,
        ...(node.groupId === undefined ? {} : { definitionId: node.groupId }),
        leaves: JSON.stringify([...collectLeafIds([node])].sort()),
      });
      walk(node.children);
    }
  };
  walk(nodes);
  return groups;
}

export function reconcileExpandedGroups(
  previous: readonly OgChooserNode[],
  next: readonly OgChooserNode[],
  expanded: ReadonlySet<string>,
  contractGroups: boolean,
): Set<string> {
  const oldGroups = collectGroups(previous);
  const newGroups = collectGroups(next);
  const countDefinitions = (groups: readonly GroupInfo[]): Map<string, number> => {
    const counts = new Map<string, number>();
    for (const group of groups) {
      if (group.definitionId === undefined) continue;
      counts.set(group.definitionId, (counts.get(group.definitionId) ?? 0) + 1);
    }
    return counts;
  };
  const oldCounts = countDefinitions(oldGroups);
  const newCounts = countDefinitions(newGroups);
  const uniqueDefinition = (group: GroupInfo): boolean => group.definitionId !== undefined
    && oldCounts.get(group.definitionId) === 1 && newCounts.get(group.definitionId) === 1;
  const semantic = (group: GroupInfo): boolean => group.definitionId === undefined
    || (oldCounts.get(group.definitionId) === 1 && newCounts.get(group.definitionId) === 1);
  const assigned = new Map<string, string>();
  const consumed = new Set<string>();

  const matchBy = (
    key: (group: GroupInfo) => string,
    eligible: (group: GroupInfo) => boolean,
  ): void => {
    const candidates = new Map<string, GroupInfo[]>();
    for (const group of oldGroups) {
      if (!eligible(group)) continue;
      const value = key(group);
      candidates.set(value, [...(candidates.get(value) ?? []), group]);
    }
    for (const group of newGroups) {
      if (assigned.has(group.id) || !eligible(group)) continue;
      const matches = (candidates.get(key(group)) ?? [])
        .filter(candidate => !consumed.has(candidate.id));
      if (matches.length !== 1) continue;
      const old = matches[0]!;
      assigned.set(group.id, old.id);
      consumed.add(old.id);
    }
  };

  matchBy(group => group.definitionId!, uniqueDefinition);
  matchBy(group => group.leaves, semantic);
  matchBy(group => group.label, semantic);
  matchBy(group => group.id, () => true);

  const result = new Set<string>();
  for (const group of newGroups) {
    const oldId = assigned.get(group.id);
    if (oldId === undefined ? !contractGroups : expanded.has(oldId)) result.add(group.id);
  }
  return result;
}
