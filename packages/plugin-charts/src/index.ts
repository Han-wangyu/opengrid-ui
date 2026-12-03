export type SparklineKind = 'line' | 'bar' | 'area';

export interface ChartRange {
  label: string;
  series: readonly { name: string; values: readonly (number | null)[] }[];
}
