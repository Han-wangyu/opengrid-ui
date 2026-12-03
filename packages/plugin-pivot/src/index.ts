export type Aggregate = 'sum' | 'avg' | 'min' | 'max' | 'count' | 'first' | 'last';

export interface PivotMeasure {
  columnId: string;
  aggregate: Aggregate;
  label?: string;
}
