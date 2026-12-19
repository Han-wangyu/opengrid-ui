import type {
  CompatFindChangedEvent,
  CompatFindColumn,
  CompatFindNode,
  CompatFindOptions,
} from './find/find-types';
import type {
  CompatBatchEditingStartedEvent,
  CompatBatchEditingStoppedEvent,
} from './batch/batch-types';
import type {
  CompatCellEditingStartedEvent,
  CompatCellEditingStoppedEvent,
  CompatCellValueChangedEvent,
  CompatRowEditingEvent,
  CompatRowValueChangedEvent,
} from './row-edit/row-edit-types';
import type { CompatRow } from './row';

export type { CompatRow } from './row';

// Generic grid-event emitter shared by the feature controllers; kept here so
// feature modules never need to import one another to name this contract.
export type EmitGridEvent = (type: string, props: Record<string, unknown>) => boolean;

// Mirrors the v37 GetRowIdParams shape (common grid params plus data/level/
// rowPinned/parentKeys); the legacy pre-v31 `parent` field is intentionally absent.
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

// Mirrors the v37 GetFindTextParams shape: common grid params plus the
// GetTextParams value/node/data triple and the column-specific getValueFormatted accessor.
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

// Mirrors the ValueGetterParams subset the facade can supply: the v37 RowNode
// and column beans do not exist compat-side, so node stays null like the other
// dialect param shapes.
export interface CompatValueGetterParams<T = CompatRow> {
  data: T | undefined;
  node: null;
  colDef: CompatColDef;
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
  // Mirrors the v37 ColDef.pinned contract (boolean | 'left' | 'right' | null);
  // null and undefined both mean unpinned at runtime.
  pinned?: boolean | 'left' | 'right' | null;
  children?: readonly CompatColDef[];
  // A getter overrides field-based display for the column, including the
  // baseline value recorded by a staged batch edit.
  valueGetter?: (params: CompatValueGetterParams) => unknown;
  // Returning null excludes the cell from find matching, mirroring v37.
  getFindText?: (params: CompatGetFindTextParams) => string | null;
  // v37 editable accepts a static flag or a per-cell callback; the callback
  // params omit node/column beans because the compat facade has neither.
  editable?: boolean | ((params: CompatEditableParams) => boolean);
  [key: string]: unknown;
}

export interface CompatEditableParams {
  data: CompatRow;
  node: null;
  colDef: CompatColDef;
  columnId: string;
  rowIndex: number;
  rowPinned?: 'top' | 'bottom';
  api: unknown;
  context: unknown;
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
  onBatchEditingStarted?: (event: CompatBatchEditingStartedEvent) => void;
  onBatchEditingStopped?: (event: CompatBatchEditingStoppedEvent) => void;
  // v37 editType; 'single' keeps the default single-cell behavior.
  editType?: 'single' | 'fullRow';
  onRowEditingStarted?: (event: CompatRowEditingEvent) => void;
  onRowEditingStopped?: (event: CompatRowEditingEvent) => void;
  onCellEditingStarted?: (event: CompatCellEditingStartedEvent) => void;
  onCellEditingStopped?: (event: CompatCellEditingStoppedEvent) => void;
  onCellValueChanged?: (event: CompatCellValueChangedEvent) => void;
  onRowValueChanged?: (event: CompatRowValueChangedEvent) => void;
  rowNumbers?: boolean | CompatRowNumbersOptions<T> | null;
  [key: string]: unknown;
}

// v37 RowNumbersOptions: the subset the core renderer can express today.
// suppressCellSelectionIntegration and enableRowResizer are accepted so
// option objects round-trip, but their behaviors wait on the cell-selection
// and row-resize surfaces; remaining ColDef picks (cellRenderer, tooltips,
// headerComponent, context menu tokens) are silently ignored, matching the
// upstream refresh-overrides whitelist dropping keys the grid cannot host.
export interface CompatRowNumbersOptions<T = CompatRow> {
  minWidth?: number;
  width?: number;
  maxWidth?: number;
  resizable?: boolean;
  suppressCellSelectionIntegration?: boolean;
  enableRowResizer?: boolean;
  valueGetter?: (params: CompatRowNumberValueParams<T>) => string | number | null | undefined;
  valueFormatter?: (params: CompatRowNumberFormatterParams<T>) => string | null | undefined;
  [key: string]: unknown;
}

export interface CompatRowNumberValueParams<T = CompatRow> {
  data: T | undefined;
  // The compat layer has no RowNode model; null mirrors getRowHeight params.
  node: null;
  api: unknown;
  context: unknown;
}

export interface CompatRowNumberFormatterParams<T = CompatRow>
  extends CompatRowNumberValueParams<T> {
  value: string | number | null | undefined;
}

export interface CompatGridApi {
  [name: string]: ((...args: unknown[]) => unknown) | undefined;
}
