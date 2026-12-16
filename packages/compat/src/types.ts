export type CompatRow = Record<string, unknown>;

export interface CompatRowIdParams<T = CompatRow> {
  data: T | undefined;
  level: number;
  parent: unknown;
  api: unknown;
  context: unknown;
}

export interface CompatHeightParams<T = CompatRow> {
  data: T | undefined;
  node: unknown;
  api: unknown;
  context: unknown;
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

export interface CompatGridOptions<T = CompatRow> {
  rowData?: readonly T[];
  columnDefs?: readonly CompatColDef[];
  getRowId?: (params: CompatRowIdParams<T>) => string;
  rowHeight?: number;
  getRowHeight?: (params: CompatHeightParams<T>) => number | null | undefined;
  pinnedTopRowData?: readonly T[];
  pinnedBottomRowData?: readonly T[];
  [key: string]: unknown;
}

export interface CompatGridApi {
  [name: string]: ((...args: unknown[]) => unknown) | undefined;
}
