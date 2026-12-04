import type { CellValue, RangeBounds } from '@opengrid-ui/core/engine';
import type { SheetMenuItem } from '@opengrid-ui/core';

export interface ChartRange {
  label: string;
  categories: readonly string[];
  series: readonly { name: string; values: readonly (number | null)[] }[];
}

export interface ChartAdapter {
  mount(container: HTMLElement, data: ChartRange): () => void;
}

export interface ChartMenuOptions {
  id?: string;
  label: string;
  chartLabel?: string;
  columns?: Readonly<Record<string, string>>;
  categoryColumn?: string;
  onChart(data: ChartRange): void | Promise<void>;
}

export async function chartRange(options: {
  label: string;
  range: RangeBounds;
  columns: readonly string[];
  read(range: RangeBounds): Promise<readonly (readonly CellValue[])[]>;
  categoryColumn?: number;
  rowIndices?: readonly number[];
}): Promise<ChartRange> {
  const rows = await options.read(options.range);
  const categories = rows.map((row, index) => {
    const value = options.categoryColumn === undefined ? (options.rowIndices?.[index] ?? options.range.top + index) + 1
      : row[options.categoryColumn];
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

export function chartMenuItem(options: ChartMenuOptions): SheetMenuItem {
  return {
    id: options.id ?? 'chart-selection',
    label: options.label,
    async action(_point, _selections, context) {
      const selected = await context?.readSelection();
      if (!selected) return;
      const category = options.categoryColumn === undefined ? -1 : selected.columnIds.indexOf(options.categoryColumn);
      const data = await chartRange({
        label: options.chartLabel ?? options.label,
        range: selected.range,
        columns: selected.columnIds.map(id => options.columns?.[id] ?? id),
        read: async () => selected.values,
        ...(selected.rowIndices && { rowIndices: selected.rowIndices }),
        ...(category >= 0 && { categoryColumn: category }),
      });
      await options.onChart({ ...data, series: data.series.filter(series => series.values.some(value => value !== null)) });
    },
  };
}
