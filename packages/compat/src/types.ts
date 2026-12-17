import type {
  CompatFindChangedEvent,
  CompatFindColumn,
  CompatFindNode,
  CompatFindOptions,
} from './find/find-types';
import type { CompatRow } from './row';

export type { CompatRow } from './row';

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

// Mirrors AG Grid 37 GetFindTextParams: AgGridCommon plus the GetTextParams
// value/node/data triple and the column-specific getValueFormatted accessor.
export interface CompatGetFindTextParams<T = CompatRow> {
  value: unknown;
  node: CompatFindNode<T>;
  data: T;
  column: CompatFindColumn | null;
  colDef: CompatColDef | null;
  getValueFormatted: () => string | null;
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
  // Returning null excludes the cell from find matching, mirroring v37.
  getFindText?: (params: CompatGetFindTextParams) => string | null;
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
  findSearchValue?: string;
  findOptions?: CompatFindOptions;
  onFindChanged?: (event: CompatFindChangedEvent<T>) => void;
  [key: string]: unknown;
}

export interface CompatGridApi {
  [name: string]: ((...args: unknown[]) => unknown) | undefined;
}
