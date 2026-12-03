import type { CellValue, ComputeEngine, ViewResult } from '../engine/protocol';
import type { GridRowSource } from './types';

export type ComputedRow = Readonly<Record<string, CellValue>>;

export function computedSource(engine: ComputeEngine, view: ViewResult): GridRowSource<ComputedRow> {
  return {
    length: view.length,
    async read(start, end, columnIds) {
      const data = await engine.window({ viewId: view.viewId, revision: view.revision, rowRange: [start, end], columnIds });
      return data.rowIds.map((id, index) => ({
        id,
        value: Object.fromEntries(columnIds.map(column => [column, data.columns[column]?.[index] ?? null])),
      }));
    },
  };
}
