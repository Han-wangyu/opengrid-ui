import type { CellValue } from '@opengrid-ui/core/engine';

export interface ServerBranch {
  key: string;
  path: readonly CellValue[];
  index: number;
  expanded: boolean;
  total: number | undefined;
  failure: { error: unknown; blocks: Set<string> } | undefined;
  children: Map<string, ServerBranch>;
}

interface ServerSpan {
  display: number;
  start: number;
  length: number;
  branch: ServerBranch;
}

export function serverTreeLayout(root: ServerBranch) {
  const spans: ServerSpan[] = [];
  const branches = new Map<string, { pending: boolean; failed: boolean }>();
  let length = 0;
  let failure: ServerBranch['failure'];

  function visit(branch: ServerBranch) {
    failure ??= branch.failure;
    const total = branch.total ?? (branch.failure ? 0 : 1);
    let start = 0;
    function append(end: number) {
      if (end <= start) return;
      spans.push({ display: length, start, length: end - start, branch });
      length += end - start;
      start = end;
    }
    const children = [...branch.children.values()]
      .filter(child => child.expanded && child.index < total)
      .sort((left, right) => left.index - right.index);
    for (const child of children) {
      append(child.index + 1);
      branches.set(child.key, { pending: child.total === undefined && !child.failure, failed: !!child.failure });
      visit(child);
    }
    append(total);
  }

  visit(root);
  return { length, spans, branches, failure };
}

export function serverWindow(spans: readonly ServerSpan[], start: number, end: number, blockSize: number) {
  let left = 0;
  let right = spans.length;
  while (left < right) {
    const mid = (left + right) >>> 1;
    const span = spans[mid]!;
    if (span.display + span.length <= start) left = mid + 1;
    else right = mid;
  }

  const pieces: { branch: ServerBranch; index: number; display: number; block: number; length: number }[] = [];
  for (let i = left; i < spans.length; i++) {
    const span = spans[i]!;
    if (span.display >= end) break;
    const from = span.start + Math.max(0, start - span.display);
    const to = span.start + Math.min(span.length, end - span.display);
    for (let index = from; index < to;) {
      const block = Math.floor(index / blockSize) * blockSize;
      const length = Math.min(to, block + blockSize) - index;
      pieces.push({ branch: span.branch, index, block, length, display: span.display + index - span.start });
      index += length;
    }
  }
  return pieces;
}
