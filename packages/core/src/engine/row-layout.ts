import { MAX_SCROLL_HEIGHT } from './geometry';
import type { RowWindow } from './geometry';

export function offsetsFor(heights: readonly number[]): Float64Array {
  const offsets = new Float64Array(heights.length + 1);
  for (let index = 0; index < heights.length; index++) {
    const height = heights[index]!;
    if (!Number.isFinite(height) || height <= 0) throw new Error('Row heights must be positive finite numbers');
    offsets[index + 1] = offsets[index]! + height;
  }
  return offsets;
}

function lowerBound(offsets: Float64Array, target: number) {
  let low = 0;
  let high = offsets.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (offsets[middle]! < target) low = middle + 1;
    else high = middle;
  }
  return low;
}

export function variableRowAt(offsets: Float64Array, position: number) {
  const edge = lowerBound(offsets, position);
  return offsets[edge] === position ? edge : edge - 1;
}

export function variableRowWindow(offsets: Float64Array, viewport: number, scrollTop: number, overscan: number): RowWindow {
  const length = offsets.length - 1;
  const logicalHeight = offsets[length]!;
  const height = Math.min(logicalHeight, MAX_SCROLL_HEIGHT);
  const travel = Math.max(0, height - viewport);
  const logicalTravel = Math.max(0, logicalHeight - viewport);
  const physical = Math.max(0, Math.min(travel, scrollTop));
  const scroll = travel > 0 ? physical * (logicalTravel / travel) : 0;
  const first = variableRowAt(offsets, scroll);
  const start = Math.max(0, first - overscan);
  const end = Math.min(length, lowerBound(offsets, scroll + viewport) + overscan);
  return { start, end, height, top: physical - scroll + offsets[start]! };
}

export function variableRowOffset(index: number, offsets: Float64Array, viewport: number) {
  const length = offsets.length - 1;
  const height = offsets[length]!;
  const travel = Math.max(0, height - viewport);
  if (travel === 0) return 0;
  const target = offsets[Math.max(0, Math.min(length, index))]!;
  return Math.min(target, travel) * (Math.max(0, Math.min(height, MAX_SCROLL_HEIGHT) - viewport) / travel);
}

export function reorder<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  if (from === to || Math.min(from, to) < 0 || Math.max(from, to) >= next.length) return next;
  const [value] = next.splice(from, 1);
  next.splice(to, 0, value!);
  return next;
}
