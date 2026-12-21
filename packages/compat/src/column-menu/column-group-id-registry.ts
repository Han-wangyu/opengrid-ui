export interface ColumnGroupCandidate {
  key: string;
  headerName: string | undefined;
  leaves: readonly string[];
  depth: number;
}

interface PreviousGroup {
  candidate: ColumnGroupCandidate;
  id: string;
}

export interface ColumnGroupIdRegistry {
  reset(): void;
  resolve(
    groups: readonly ColumnGroupCandidate[],
    used: Set<string>,
    reserved: ReadonlySet<string>,
  ): string[];
}

function available(id: string, used: ReadonlySet<string>, reserved: ReadonlySet<string>): boolean {
  return !used.has(id) && !reserved.has(id);
}

function lowestFree(used: Set<string>, reserved: ReadonlySet<string>): string {
  let next = 0;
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
  return {
    reset() {
      previous = [];
    },
    resolve(groups, used, reserved) {
      const ids = new Array<string | undefined>(groups.length);
      const claimedPrevious = new Set<number>();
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

      const leafSets = groups.map(group => new Set(group.leaves));
      previous.forEach((old, previousIndex) => {
        if (claimedPrevious.has(previousIndex)) return;
        const oldLeaves = old.candidate.leaves;
        const oldPositions = new Map(oldLeaves.map((id, index) => [id, index]));
        let bestIndex = -1;
        let bestLast = -1;
        let bestOverlap = 0;
        groups.forEach((group, index) => {
          if (ids[index] !== undefined || group.depth !== old.candidate.depth) return;
          const leaves = leafSets[index];
          if (!leaves) return;
          let last = -1;
          let overlap = 0;
          for (const id of leaves) {
            const oldPosition = oldPositions.get(id);
            if (oldPosition === undefined) continue;
            overlap += 1;
            last = Math.max(last, oldPosition);
          }
          if (overlap === 0) return;
          if (last > bestLast || (last === bestLast && overlap > bestOverlap)) {
            bestIndex = index;
            bestLast = last;
            bestOverlap = overlap;
          }
        });
        if (bestIndex >= 0) claim(bestIndex, previousIndex);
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
