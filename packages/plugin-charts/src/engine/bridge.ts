import type { CellValue, RangeBounds } from '@opengrid-ui/core/engine';

export interface ChartRange {
  label: string;
  categories: readonly string[];
  series: readonly { name: string; values: readonly (number | null)[] }[];
}

export interface ChartAdapter {
  mount(container: HTMLElement, data: ChartRange): () => void;
}

export async function chartRange(options: {
  label: string;
  range: RangeBounds;
  columns: readonly string[];
  read(range: RangeBounds): Promise<readonly (readonly CellValue[])[]>;
  categoryColumn?: number;
}): Promise<ChartRange> {
  const rows = await options.read(options.range);
  const categories = rows.map((row, index) => {
    const value = options.categoryColumn === undefined ? options.range.top + index + 1 : row[options.categoryColumn];
    return String(value ?? '');
  });
  const series = options.columns.flatMap((name, index) => index === options.categoryColumn ? [] : [{
    name,
    values: rows.map(row => typeof row[index] === 'number' && Number.isFinite(row[index]) ? row[index] as number : null),
  }]);
  return { label: options.label, categories, series };
}

export function attachChart(container: HTMLElement, adapter: ChartAdapter, data: ChartRange): () => void {
  return adapter.mount(container, data);
}
