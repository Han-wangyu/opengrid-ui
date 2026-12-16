export type CompatRow = Record<string, unknown>;

export interface CompatRowIdParams {
  data: CompatRow | undefined;
  level: number;
  parent: unknown;
  api: unknown;
  context: unknown;
}

export interface CompatHeightParams {
  data: CompatRow | undefined;
  node: unknown;
}

export interface CompatColDef {
  colId?: string;
  field?: string;
  headerName?: string;
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  sortable?: boolean;
  pinned?: boolean | 'left' | 'right';
  children?: readonly CompatColDef[];
  [key: string]: unknown;
}

export interface CompatGridOptions {
  rowData?: readonly CompatRow[];
  columnDefs?: readonly CompatColDef[];
  getRowId?: (params: CompatRowIdParams) => string;
  rowHeight?: number;
  getRowHeight?: (params: CompatHeightParams) => number | null | undefined;
  pinnedTopRowData?: readonly CompatRow[];
  pinnedBottomRowData?: readonly CompatRow[];
  [key: string]: unknown;
}

export interface CompatGridApi {
  [name: string]: ((...args: unknown[]) => unknown) | undefined;
}
