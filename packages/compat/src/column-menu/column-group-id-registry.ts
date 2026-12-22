import { sameValueZero } from '../options/column-definition-snapshot';

export interface ColumnGroupCandidate {
  key: string;
  headerName: unknown;
  headerSource?: { headerName?: unknown } | undefined;
  leaves: readonly string[];
  reusedLeaves?: readonly string[] | undefined;
  depth: number;
  dfsOrder: number;
}

interface PreviousGroup {
  candidate: ColumnGroupCandidate;
  id: string;
}

export interface ColumnGroupLeafPadding {
  leaves: readonly string[];
  reusedLeaves?: readonly string[] | undefined;
  depth: number;
  count: number;
  dfsOrder: number;
}

interface PreviousPadding {
  ids: string[];
  maxDepth: number;
  depth: number;
  leaves: readonly string[];
}

export interface ColumnGroupIdRegistry {
  reset(): void;
  hasPreviousLeaf(id: string): boolean;
  resolve(
    groups: readonly ColumnGroupCandidate[],
    used: Set<string>,
    reserved: ReadonlySet<string>,
    leafPadding?: readonly ColumnGroupLeafPadding[],
    trackHistory?: boolean,
  ): string[];
}

function available(id: string, used: ReadonlySet<string>, reserved: ReadonlySet<string>): boolean {
  return !used.has(id) && !reserved.has(id);
}

function lowestFree(
  used: Set<string>,
  reserved: ReadonlySet<string>,
  start = 0,
): string {
  let next = start;
  while (!available(String(next), used, reserved)) next += 1;
  const id = String(next);
  used.add(id);
  return id;
}

function groupHeader(group: ColumnGroupCandidate): unknown {
  const header = group.headerSource ? group.headerSource.headerName : group.headerName;
  return header ?? '';
}

export function createColumnGroupIdRegistry(): ColumnGroupIdRegistry {
  let previous: PreviousGroup[] = [];
  let previousPadding: PreviousPadding[] = [];
  let previousLeafIds = new Set<string>();
  return {
    reset() {
      previous = [];
      previousPadding = [];
      previousLeafIds = new Set();
    },
    hasPreviousLeaf(id) {
      return previousLeafIds.has(id);
    },
    resolve(groups, used, reserved, leafPadding = [], trackHistory = true) {
      const ids = new Array<string | undefined>(groups.length);
      const matchedGroups = new Set<number>();
      const claimedPrevious = new Set<number>();
      const preserved = new Map<number, PreviousPadding>();
      const claimedPadding = new Set<number>();
      const preserveMatches = (
        positive: boolean,
        retainable: boolean,
        pureSubsetOnly = false,
      ): void => {
        leafPadding.forEach((next, index) => {
          if (preserved.has(index) || (next.count > 0) !== positive) return;
          const nextMaxDepth = next.depth + next.count;
          const nextLeaves = new Set(next.leaves);
          const reusedLeaves = next.reusedLeaves === undefined
            ? undefined : new Set(next.reusedLeaves);
          const continues = (id: string): boolean => reusedLeaves?.has(id) ?? true;
          let bestIndex = -1;
          let bestOverlap = 0;
          let bestHasNewLeaves = false;
          previousPadding.forEach((old, oldIndex) => {
            if (claimedPadding.has(oldIndex)) return;
            const shrinkZeroRetained = nextMaxDepth < old.maxDepth
              && next.count === 0
              && old.depth > 0
              && next.depth > 0
              && old.leaves.length > 1;
            if (old.maxDepth !== nextMaxDepth && !shrinkZeroRetained) return;
            if (retainable && old.ids.length < next.count) return;
            if (old.ids.some(id => used.has(id))) return;
            const oldLeaves = new Set(old.leaves);
            const overlap = old.leaves.reduce(
              (total, id) => total + (nextLeaves.has(id) && continues(id) ? 1 : 0), 0);
            const hasNewLeaves = next.leaves.some(id => !oldLeaves.has(id) || !continues(id));
            if (pureSubsetOnly && hasNewLeaves) return;
            if (overlap > bestOverlap
              || (overlap === bestOverlap && bestIndex >= 0 && !hasNewLeaves && bestHasNewLeaves)) {
              bestIndex = oldIndex;
              bestOverlap = overlap;
              bestHasNewLeaves = hasNewLeaves;
            }
          });
          if (bestIndex < 0) return;
          const old = previousPadding[bestIndex];
          if (!old) return;
          claimedPadding.add(bestIndex);
          old.ids.forEach(id => used.add(id));
          if (!bestHasNewLeaves) preserved.set(index, old);
        });
      };
      preserveMatches(true, true, true);
      preserveMatches(true, true);
      preserveMatches(true, false);
      preserveMatches(false, true);
      const claim = (index: number, previousIndex: number): void => {
        const old = previous[previousIndex];
        const id = old?.id;
        if (id === undefined) return;
        matchedGroups.add(index);
        claimedPrevious.add(previousIndex);
        if (!available(id, used, reserved)) return;
        ids[index] = id;
        used.add(id);
      };

      const exact = new Map<string, number>();
      const exactByHeader = new Map<string, number>();
      previous.forEach((old, index) => {
        exact.set(old.candidate.key, index);
        exactByHeader.set(
          JSON.stringify([groupHeader(old.candidate), old.candidate.key]), index);
      });
      const matchExact = (sameHeaderOnly: boolean): void => {
        groups.forEach((group, index) => {
          const fullyReused = group.reusedLeaves === undefined
            || group.reusedLeaves.length === group.leaves.length;
          if (matchedGroups.has(index) || !fullyReused) return;
          const key = sameHeaderOnly
            ? JSON.stringify([groupHeader(group), group.key]) : group.key;
          const previousIndex = (sameHeaderOnly ? exactByHeader : exact).get(key);
          if (previousIndex !== undefined && !claimedPrevious.has(previousIndex)) {
            claim(index, previousIndex);
          }
        });
      };

      const matchOverlap = (sameHeaderOnly: boolean): void => {
        for (let index = groups.length - 1; index >= 0; index -= 1) {
          if (matchedGroups.has(index)) continue;
          const group = groups[index];
          if (!group) continue;
          let bestPrevious = -1;
          let bestOverlap = 0;
          let bestDepth = -1;
          let bestFirst = Number.MAX_SAFE_INTEGER;
          const reusedLeaves = group.reusedLeaves === undefined
            ? undefined : new Set(group.reusedLeaves);
          previous.forEach((old, previousIndex) => {
            if (claimedPrevious.has(previousIndex)) return;
            if (sameHeaderOnly
              && !sameValueZero(groupHeader(old.candidate), groupHeader(group))) return;
            const oldLeaves = new Set(old.candidate.leaves);
            let overlap = 0;
            let first = Number.MAX_SAFE_INTEGER;
            group.leaves.forEach((id, position) => {
              if (!oldLeaves.has(id) || (reusedLeaves && !reusedLeaves.has(id))) return;
              overlap += 1;
              first = Math.min(first, position);
            });
            if (overlap === 0) return;
            if (overlap > bestOverlap
              || (overlap === bestOverlap && old.candidate.depth > bestDepth)
              || (overlap === bestOverlap && old.candidate.depth === bestDepth
                && first < bestFirst)) {
              bestPrevious = previousIndex;
              bestOverlap = overlap;
              bestDepth = old.candidate.depth;
              bestFirst = first;
            }
          });
          if (bestPrevious >= 0) claim(index, bestPrevious);
        }
      };

      matchExact(true);
      matchOverlap(true);
      groups.forEach((group, index) => {
        if (matchedGroups.has(index)) return;
        const previousIndex = previous.findIndex((old, oldIndex) =>
          !claimedPrevious.has(oldIndex)
          && sameValueZero(groupHeader(old.candidate), groupHeader(group)));
        if (previousIndex >= 0) claim(index, previousIndex);
      });
      matchExact(false);
      matchOverlap(false);

      const unmatchedGroups = groups.flatMap((group, index) => !matchedGroups.has(index) ? [index] : []);
      const unmatchedPrevious = previous.flatMap((old, index) =>
        !claimedPrevious.has(index) ? [index] : []);
      if (unmatchedGroups.length > 0 && unmatchedGroups.length === unmatchedPrevious.length) {
        unmatchedGroups.forEach((groupIndex, position) => {
          const previousIndex = unmatchedPrevious[position];
          if (previousIndex !== undefined) claim(groupIndex, previousIndex);
        });
      }

      const nextPadding: PreviousPadding[] = [];
      const allocatePadding = (next: ColumnGroupLeafPadding, index: number): void => {
        const { depth, count, leaves } = next;
        if (count <= 0) return;
        const old = preserved.get(index);
        let retained: string[];
        if (old && count <= old.ids.length) {
          retained = old.ids.slice(old.ids.length - count);
        } else {
          retained = [];
        }
        while (retained.length < count) {
          retained.push(lowestFree(used, reserved, groups.length));
        }
        nextPadding.push({ ids: retained, maxDepth: depth + count, depth, leaves });
      };

      const pending: { dfsOrder: number; allocate: () => void }[] = [];
      groups.forEach((group, index) => {
        if (ids[index] !== undefined) return;
        pending.push({
          dfsOrder: group.dfsOrder,
          allocate: () => {
            ids[index] = lowestFree(used, reserved);
          },
        });
      });
      leafPadding.forEach((next, index) => {
        pending.push({ dfsOrder: next.dfsOrder, allocate: () => allocatePadding(next, index) });
      });
      pending.sort((a, b) => a.dfsOrder - b.dfsOrder);
      pending.forEach(entry => entry.allocate());

      const resolved = groups.map((group, index) => {
        const existing = ids[index];
        if (existing !== undefined) return existing;
        return lowestFree(used, reserved);
      });
      const nextPrevious: PreviousGroup[] = [];
      resolved.forEach((id, index) => {
        const candidate = groups[index];
        if (candidate) nextPrevious.push({ candidate, id });
      });
      if (trackHistory) {
        previous = nextPrevious;
        previousPadding = nextPadding;
        previousLeafIds = new Set(leafPadding.flatMap(entry => entry.leaves));
      }
      return resolved;
    },
  };
}
