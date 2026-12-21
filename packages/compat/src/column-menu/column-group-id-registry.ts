export interface ColumnGroupCandidate {
  key: string;
  headerName: string | undefined;
  leaves: readonly string[];
  depth: number;
  rootIndex: number;
}

interface PreviousGroup {
  candidate: ColumnGroupCandidate;
  id: string;
}

export interface ColumnGroupLeafPadding {
  id: string;
  depth: number;
  count: number;
  rootIndex: number;
}

interface PreviousPadding {
  ids: string[];
  maxDepth: number;
}

export interface ColumnGroupIdRegistry {
  reset(): void;
  resolve(
    groups: readonly ColumnGroupCandidate[],
    used: Set<string>,
    reserved: ReadonlySet<string>,
    leafPadding?: readonly ColumnGroupLeafPadding[],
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

function headerCounts(groups: readonly ColumnGroupCandidate[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const group of groups) {
    if (group.headerName === undefined) continue;
    counts.set(group.headerName, (counts.get(group.headerName) ?? 0) + 1);
  }
  return counts;
}

export function createColumnGroupIdRegistry(): ColumnGroupIdRegistry {
  let previous: PreviousGroup[] = [];
  let previousRootLeaves = new Map<string, PreviousPadding>();
  return {
    reset() {
      previous = [];
      previousRootLeaves = new Map();
    },
    resolve(groups, used, reserved, leafPadding = []) {
      const ids = new Array<string | undefined>(groups.length);
      const claimedPrevious = new Set<number>();
      const preserved = new Set<string>();
      const incoming = new Map(leafPadding.map(leaf => [leaf.id, leaf]));
      for (const [leafId, old] of previousRootLeaves) {
        const next = incoming.get(leafId);
        if (!next) continue;
        const nextMaxDepth = next.depth + next.count;
        const collision = old.ids.some(id => used.has(id));
        if (nextMaxDepth === old.maxDepth && !collision) {
          old.ids.forEach(id => used.add(id));
          preserved.add(leafId);
        }
      }
      const claim = (index: number, previousIndex: number): boolean => {
        const old = previous[previousIndex];
        const id = old?.id;
        if (id === undefined || !available(id, used, reserved)) return false;
        ids[index] = id;
        used.add(id);
        claimedPrevious.add(previousIndex);
        return true;
      };

      const oldHeaders = headerCounts(previous.map(old => old.candidate));
      const newHeaders = headerCounts(groups);
      const byHeader = new Map<string, number>();
      previous.forEach((old, index) => {
        if (old.candidate.headerName !== undefined) byHeader.set(old.candidate.headerName, index);
      });
      groups.forEach((group, index) => {
        if (group.headerName === undefined) return;
        if (newHeaders.get(group.headerName) !== 1 || oldHeaders.get(group.headerName) !== 1) return;
        const previousIndex = byHeader.get(group.headerName);
        if (previousIndex !== undefined) claim(index, previousIndex);
      });

      const exact = new Map<string, number>();
      previous.forEach((old, index) => exact.set(old.candidate.key, index));
      groups.forEach((group, index) => {
        if (ids[index] !== undefined) return;
        const previousIndex = exact.get(group.key);
        if (previousIndex !== undefined && !claimedPrevious.has(previousIndex)) {
          claim(index, previousIndex);
        }
      });

      for (let index = groups.length - 1; index >= 0; index -= 1) {
        if (ids[index] !== undefined) continue;
        const group = groups[index];
        if (!group) continue;
        let bestPrevious = -1;
        let bestOverlap = 0;
        let bestFirst = Number.MAX_SAFE_INTEGER;
        previous.forEach((old, previousIndex) => {
          if (claimedPrevious.has(previousIndex) || old.candidate.depth !== group.depth) return;
          if (!available(old.id, used, reserved)) return;
          const oldLeaves = new Set(old.candidate.leaves);
          let overlap = 0;
          let first = Number.MAX_SAFE_INTEGER;
          group.leaves.forEach((id, position) => {
            if (!oldLeaves.has(id)) return;
            overlap += 1;
            first = Math.min(first, position);
          });
          if (overlap === 0) return;
          if (overlap > bestOverlap
            || (overlap === bestOverlap && first < bestFirst)) {
            bestPrevious = previousIndex;
            bestOverlap = overlap;
            bestFirst = first;
          }
        });
        if (bestPrevious >= 0) claim(index, bestPrevious);
      }

      const oldRootLeaves = previousRootLeaves;
      previousRootLeaves = new Map();
      const allocatePadding = (next: ColumnGroupLeafPadding): void => {
        const { id: leafId, depth, count } = next;
        if (count <= 0) return;
        const old = oldRootLeaves.get(leafId);
        let retained: string[];
        if (old && preserved.has(leafId) && count <= old.ids.length) {
          retained = old.ids.slice(old.ids.length - count);
        } else {
          retained = [];
        }
        while (retained.length < count) {
          retained.push(lowestFree(used, reserved, groups.length));
        }
        previousRootLeaves.set(leafId, { ids: retained, maxDepth: depth + count });
      };

      const roots = new Map<number, {
        groupIndices: number[];
        padding: ColumnGroupLeafPadding[];
      }>();
      const rootEntry = (rootIndex: number) => {
        const existing = roots.get(rootIndex);
        if (existing) return existing;
        const created = { groupIndices: [], padding: [] };
        roots.set(rootIndex, created);
        return created;
      };
      groups.forEach((group, index) => {
        if (ids[index] !== undefined) return;
        rootEntry(group.rootIndex).groupIndices.push(index);
      });
      leafPadding.forEach(next => {
        rootEntry(next.rootIndex).padding.push(next);
      });
      [...roots.keys()].sort((a, b) => a - b).forEach(rootIndex => {
        const root = rootEntry(rootIndex);
        root.groupIndices.forEach(index => {
          ids[index] = lowestFree(used, reserved);
        });
        root.padding.forEach(allocatePadding);
      });

      const resolved = groups.map((group, index) => {
        const existing = ids[index];
        if (existing !== undefined) return existing;
        return lowestFree(used, reserved);
      });
      previous = [];
      resolved.forEach((id, index) => {
        const candidate = groups[index];
        if (candidate) previous.push({ candidate, id });
      });
      return resolved;
    },
  };
}
