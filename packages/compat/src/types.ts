export type CompatRow = Record<string, unknown>;

// Mirrors AG Grid 37 GetRowIdParams (AgGridCommon + data/level/rowPinned/
// parentKeys); the legacy pre-v31 `parent` field is intentionally absent.
export interface CompatRowIdParams<T = CompatRow> {
  data: T;
  level: number;
  rowPinned?: 'top' | 'bottom' | null | undefined;
  parentKeys?: string[] | undefined;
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
  // Mirrors AG Grid 37 ColDef.pinned (boolean | 'left' | 'right' | null);
  // null and undefined both mean unpinned at runtime.
  pinned?: boolean | 'left' | 'right' | null;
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
