import { collectLeafIds } from '../engine/column-chooser';
import type { OgChooserNode } from '../engine/column-chooser';

interface GroupInfo {
  id: string;
  label: string;
  definitionId?: string;
  leaves: string;
  leafIds: ReadonlySet<string>;
  height: number;
  occurrence: number;
}

function groupHeight(node: OgChooserNode): number {
  let childHeight = 0;
  for (const child of node.children ?? []) {
    if (child.children !== undefined) childHeight = Math.max(childHeight, groupHeight(child));
  }
  return childHeight + 1;
}

function collectGroups(nodes: readonly OgChooserNode[]): GroupInfo[] {
  const groups: GroupInfo[] = [];
  const definitions = new Map<string, number>();
  let unkeyed = 0;
  const walk = (list: readonly OgChooserNode[]): void => {
    for (const node of list) {
      if (node.children === undefined) continue;
      const leafIds = [...collectLeafIds([node])].sort();
      const definitionId = node.groupId;
      const occurrence = definitionId === undefined
        ? unkeyed++
        : (definitions.get(definitionId) ?? 0);
      if (definitionId !== undefined) definitions.set(definitionId, occurrence + 1);
      groups.push({
        id: node.id,
        label: node.label,
        height: groupHeight(node),
        occurrence,
        ...(definitionId === undefined ? {} : { definitionId }),
        leaves: JSON.stringify(leafIds),
        leafIds: new Set(leafIds),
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
  const countLabels = (groups: readonly GroupInfo[]): Map<string, number> => {
    const counts = new Map<string, number>();
    for (const group of groups) {
      if (group.definitionId !== undefined
        && (oldCounts.get(group.definitionId) !== 1 || newCounts.get(group.definitionId) !== 1)) continue;
      counts.set(group.label, (counts.get(group.label) ?? 0) + 1);
    }
    return counts;
  };
  const oldLabelCounts = countLabels(oldGroups);
  const newLabelCounts = countLabels(newGroups);
  const uniqueDefinition = (group: GroupInfo): boolean => group.definitionId !== undefined
    && oldCounts.get(group.definitionId) === 1 && newCounts.get(group.definitionId) === 1;
  const semantic = (group: GroupInfo): boolean => group.definitionId === undefined
    || (oldCounts.get(group.definitionId) === 1 && newCounts.get(group.definitionId) === 1);
  const uniqueLabel = (group: GroupInfo): boolean => semantic(group)
    && oldLabelCounts.get(group.label) === 1 && newLabelCounts.get(group.label) === 1;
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
  matchBy(group => group.label, uniqueLabel);
  matchBy(group => `${group.height}:${group.leaves}`, semantic);
  matchBy(group => group.leaves, semantic);
  const subset = (left: ReadonlySet<string>, right: ReadonlySet<string>): boolean =>
    [...left].every(id => right.has(id));
  // The retained fragment of a split is the later sibling; leading fragments
  // behave like newly inserted groups.
  for (const group of [...newGroups].reverse()) {
    if (assigned.has(group.id) || !semantic(group)) continue;
    const matches = oldGroups.filter(candidate => !consumed.has(candidate.id)
      && semantic(candidate) && candidate.height === group.height
      && (subset(candidate.leafIds, group.leafIds) || subset(group.leafIds, candidate.leafIds)));
    if (matches.length !== 1) continue;
    assigned.set(group.id, matches[0]!.id);
    consumed.add(matches[0]!.id);
  }
  matchBy(group => group.label, semantic);
  matchBy(group => group.definitionId === undefined
    ? `U:${group.occurrence}`
    : `K:${group.definitionId}\0${group.occurrence}`, () => true);

  const result = new Set<string>();
  for (const group of newGroups) {
    const oldId = assigned.get(group.id);
    if (oldId === undefined ? !contractGroups : expanded.has(oldId)) result.add(group.id);
  }
  return result;
}
