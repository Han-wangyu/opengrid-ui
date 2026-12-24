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
  fragment: boolean;
  family: string | undefined;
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
        fragment: node.splitFragment === true,
        family: node.fragmentFamily,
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

  const matchUniqueBy = (
    key: (group: GroupInfo) => string,
    eligible: (group: GroupInfo) => boolean,
  ): void => {
    const oldRemaining = oldGroups.filter(group => !consumed.has(group.id) && eligible(group));
    const newRemaining = newGroups.filter(group => !assigned.has(group.id) && eligible(group));
    const oldCountsByKey = new Map<string, number>();
    const newCountsByKey = new Map<string, number>();
    for (const group of oldRemaining) {
      const value = key(group);
      oldCountsByKey.set(value, (oldCountsByKey.get(value) ?? 0) + 1);
    }
    for (const group of newRemaining) {
      const value = key(group);
      newCountsByKey.set(value, (newCountsByKey.get(value) ?? 0) + 1);
    }
    for (const group of newRemaining) {
      const value = key(group);
      if (oldCountsByKey.get(value) !== 1 || newCountsByKey.get(value) !== 1) continue;
      const old = oldRemaining.find(candidate => key(candidate) === value)!;
      assigned.set(group.id, old.id);
      consumed.add(old.id);
    }
  };

  const matchUniqueLabels = (): void => {
    matchUniqueBy(group => group.label, semantic);
    matchUniqueBy(group => `${group.height}:${group.label}`, semantic);
  };

  const subset = (left: ReadonlySet<string>, right: ReadonlySet<string>): boolean =>
    [...left].every(id => right.has(id));
  const sameFragmentDefinition = (old: GroupInfo, group: GroupInfo): boolean => {
    const sameUnkeyedFamily = old.family === undefined
      ? group.family === old.id
      : old.family === group.family;
    return old.definitionId === group.definitionId
      && (old.definitionId !== undefined || sameUnkeyedFamily
        || (old.label === group.label && old.height === group.height));
  };
  const properSubset = (left: ReadonlySet<string>, right: ReadonlySet<string>): boolean =>
    left.size < right.size && subset(left, right);
  const overlaps = (left: ReadonlySet<string>, right: ReadonlySet<string>): boolean =>
    [...left].some(id => right.has(id));
  const sameFragmentSource = (old: GroupInfo, group: GroupInfo): boolean =>
    old.family === undefined || group.family === undefined || old.family === group.family;
  const keyedFamilies = (groups: readonly GroupInfo[], definitionId: string): GroupInfo[][] => {
    const families = new Map<string, GroupInfo[]>();
    for (const group of groups) {
      if (group.definitionId !== definitionId) continue;
      const key = group.family ?? (group.fragment ? group.label : group.id);
      const members = families.get(key) ?? [];
      members.push(group);
      families.set(key, members);
    }
    return [...families.values()];
  };
  for (const [definitionId] of oldCounts) {
    const oldFamilies = keyedFamilies(oldGroups, definitionId);
    const newFamilies = keyedFamilies(newGroups, definitionId);
    if (oldFamilies.length < 2 && newFamilies.length < 2) continue;
    const count = Math.min(oldFamilies.length, newFamilies.length);
    for (let index = 0; index < count; index += 1) {
      const oldFamily = oldFamilies[index]!;
      const trailing = oldFamily.at(-1)!;
      for (const group of newFamilies[index]!) assigned.set(group.id, trailing.id);
      for (const old of oldFamily) consumed.add(old.id);
    }
  }
  for (const old of oldGroups) {
    if (!old.fragment || consumed.has(old.id)) continue;
    const family = oldGroups.filter(candidate => candidate.fragment && !consumed.has(candidate.id)
      && sameFragmentDefinition(old, candidate) && sameFragmentSource(old, candidate));
    const oldLeaves = new Set<string>();
    let familyHeight = 0;
    for (const candidate of family) {
      familyHeight = Math.max(familyHeight, candidate.height);
      for (const id of candidate.leafIds) oldLeaves.add(id);
    }
    const familyIds = new Set(family.map(candidate => candidate.id));
    const claimedByOther = (group: GroupInfo): boolean => oldGroups.some(other => !consumed.has(other.id)
      && !familyIds.has(other.id) && !subset(other.leafIds, oldLeaves) && overlaps(other.leafIds, group.leafIds)
      && ((other.definitionId === group.definitionId && other.label === group.label)
        || other.height === group.height));
    const fragments = newGroups.filter(group => !assigned.has(group.id)
      && (sameFragmentDefinition(old, group)
        || (old.family !== undefined && group.family === undefined
          && old.definitionId === group.definitionId
          && (group.height === familyHeight
            || (subset(oldLeaves, group.leafIds) && family.some(candidate => candidate.height === group.height)))))
      && (group.family !== undefined || !claimedByOther(group))
      && sameFragmentSource(old, group)
      && (group.family === old.family || overlaps(group.leafIds, oldLeaves)));
    if (fragments.length === 0) continue;
    const trailing = family.at(-1)!;
    for (const group of fragments) assigned.set(group.id, trailing.id);
    for (const candidate of family) consumed.add(candidate.id);
  }
  for (const old of oldGroups) {
    if (consumed.has(old.id)) continue;
    const fragments = newGroups.filter(group => !assigned.has(group.id) && group.fragment
      && sameFragmentDefinition(old, group) && properSubset(group.leafIds, old.leafIds));
    if (fragments.length < 2) continue;
    for (const group of fragments) assigned.set(group.id, old.id);
    consumed.add(old.id);
  }

  matchBy(group => group.definitionId!, uniqueDefinition);
  matchUniqueLabels();
  matchBy(group => `${group.height}:${group.leaves}`, semantic);
  matchBy(group => group.leaves, semantic);
  matchUniqueLabels();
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
  matchBy(group => `K:${group.definitionId}\0${group.occurrence}`,
    group => group.definitionId !== undefined);
  const oldUnkeyed = oldGroups.filter(group => group.definitionId === undefined && !consumed.has(group.id));
  const newUnkeyed = newGroups.filter(group => group.definitionId === undefined && !assigned.has(group.id));
  for (let index = 0; index < Math.min(oldUnkeyed.length, newUnkeyed.length); index += 1) {
    const old = oldUnkeyed[index]!;
    const group = newUnkeyed[index]!;
    assigned.set(group.id, old.id);
  }

  const result = new Set<string>();
  for (const group of newGroups) {
    const oldId = assigned.get(group.id);
    if (oldId === undefined ? !contractGroups : expanded.has(oldId)) result.add(group.id);
  }
  return result;
}
