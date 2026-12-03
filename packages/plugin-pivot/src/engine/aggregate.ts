import type { CellValue } from '@opengrid-ui/core/engine';

export type Aggregate = 'sum' | 'avg' | 'min' | 'max' | 'count' | 'first' | 'last';
export type Aggregator = Aggregate | ((values: readonly CellValue[]) => CellValue);

export interface PivotMeasure {
  columnId: string;
  aggregate: Aggregator;
  label?: string;
  id?: string;
}

export function accumulator(kind: Aggregator) {
  let length = 0;
  let numeric = 0;
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;
  let first: CellValue = null;
  let last: CellValue = null;
  const custom: CellValue[] | undefined = typeof kind === 'function' ? [] : undefined;
  return {
    add(value: CellValue) {
      if (length === 0) first = value;
      length++;
      last = value;
      custom?.push(value);
      if (typeof value === 'number' && Number.isFinite(value)) {
        numeric++;
        sum += value;
        min = Math.min(min, value);
        max = Math.max(max, value);
      }
    },
    value(): CellValue {
      if (typeof kind === 'function') return kind(custom!);
      switch (kind) {
        case 'sum': return sum;
        case 'avg': return numeric ? sum / numeric : null;
        case 'min': return numeric ? min : null;
        case 'max': return numeric ? max : null;
        case 'count': return length;
        case 'first': return first;
        case 'last': return last;
      }
    },
  };
}
