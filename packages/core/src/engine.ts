export type {
  CellValue, EngineEnvelope, CellPatch, ColumnarPatch, EditBatch, EditAck,
  ViewportQuery, Dataset, SortColumn, FilterColumn, ComputeView, ViewResult,
  ViewportWindow, ComputeEngine,
} from './engine/protocol';
export * from './engine/store';
export { createColumnEngine } from './engine/column-engine';
export type { NumericSort } from './engine/view-index';
