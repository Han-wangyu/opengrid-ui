import type { CellValue, RangeStats } from './protocol';

export function createRangeStats() {
  let count = 0;
  let numbers = 0;
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;
  return {
    add(value: CellValue) {
      if (value !== '' && value !== null) count++;
      if (typeof value !== 'number' || !Number.isFinite(value)) return;
      numbers++;
      sum += value;
      min = Math.min(min, value);
      max = Math.max(max, value);
    },
    result(): RangeStats {
      return { count, sum, average: numbers ? sum / numbers : null, min: numbers ? min : null, max: numbers ? max : null };
    },
  };
}

export function rangeStats(values: Iterable<CellValue>): RangeStats {
  const stats = createRangeStats();
  for (const value of values) stats.add(value);
  return stats.result();
}
