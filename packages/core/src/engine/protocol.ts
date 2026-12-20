export type CellValue = string | number | boolean | null;

export interface EngineEnvelope<T> {
  protocolVersion: 1;
  datasetEpoch: number;
  revision: number;
  requestId: string;
  generation?: number;
  payload: T;
}

export interface CellPatch {
  rowId: string;
  columnId: string;
  value: CellValue;
}

export interface ColumnarPatch {
  columnId: string;
  rowIds: readonly string[];
  values: readonly CellValue[];
}

interface Transaction {
  txId: string;
  baseRevision: number;
  schemaVersion: number;
}

export type EditBatch = Transaction & (
  | { mode: 'cells'; changes: readonly CellPatch[] }
  | { mode: 'columnar-patch'; changes: readonly ColumnarPatch[] }
);

export interface EditAck {
  txId: string;
  revision: number;
  inverse: readonly CellPatch[];
}

export interface ViewportRange {
  rowRange: readonly [start: number, end: number];
  columnIds: readonly string[];
}

export interface ViewReference {
  viewId: string;
  revision: number;
  viewVersion?: number;
}

export interface ViewportQuery extends ViewportRange, ViewReference {}

export interface SelectionSummaryQuery extends ViewReference {
  ranges: readonly ViewportRange[];
}

export interface RangeStats {
  count: number;
  sum: number;
  average: number | null;
  min: number | null;
  max: number | null;
}

export interface Dataset {
  rowIds?: readonly string[];
  columns: Readonly<Record<string, readonly CellValue[] | Float64Array | Int32Array>>;
  length: number;
  schemaVersion: number;
}

export interface SortColumn {
  id: string;
  desc?: boolean;
  sortIndex?: number | null;
}

export interface FilterColumn {
  id: string;
  values: readonly CellValue[];
}

export interface ComputeView {
  sort?: readonly SortColumn[];
  filters?: readonly FilterColumn[];
}

export interface ViewResult extends ViewReference {
  length: number;
}

export interface ViewportWindow {
  revision: number;
  start: number;
  rowIds: string[];
  columns: Record<string, CellValue[]>;
}

export interface ComputeEngine {
  reset(dataset: Dataset): Promise<void>;
  view(id: string, options: ComputeView): Promise<ViewResult>;
  window(options: ViewportQuery): Promise<ViewportWindow>;
  summarize?(query: SelectionSummaryQuery): Promise<RangeStats>;
  edit(batch: EditBatch): Promise<EditAck>;
  dispose(): void;
}
