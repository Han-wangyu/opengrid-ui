import type { CellValue, ComputeEngine, ViewportRange, ViewResult } from '../engine/protocol';
import type { GridRowSource } from './types';

export type ComputedRow = Readonly<Record<string, CellValue>>;

export function computedSource(engine: ComputeEngine, view: ViewResult): GridRowSource<ComputedRow> {
  const summarize = engine.summarize?.bind(engine);
  const { length, ...reference } = view;
  return {
    length,
    async read(start, end, columnIds) {
      const data = await engine.window({ ...reference, rowRange: [start, end], columnIds });
      return data.rowIds.map((id, index) => ({
        id,
        value: Object.fromEntries(columnIds.map(column => [column, data.columns[column]?.[index] ?? null])),
      }));
    },
    ...(summarize && {
      summarize: (ranges: readonly ViewportRange[]) => summarize({ ...reference, ranges }),
    }),
  };
}
