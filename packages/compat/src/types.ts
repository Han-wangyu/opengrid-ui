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

// Neutral menu item definition; string tokens are accepted alongside objects
// in the columnMenuItems/mainMenuItems arrays. Tokens without a backing module
// are silently dropped at resolution time.
export interface CompatMenuItemDef {
  name: string;
  ariaLabel?: string;
  disabled?: boolean;
  shortcut?: string;
  checked?: boolean;
  menuItemRole?: 'menuitem' | 'menuitemcheckbox' | 'menuitemradio';
  cssClasses?: string[];
  tooltip?: string;
  suppressCloseOnSelect?: boolean;
  subMenu?: Array<string | CompatMenuItemDef>;
  action?(params: CompatMenuItemActionParams): void;
  icon?: string;
  [key: string]: unknown;
}

interface CompatMenuItemActionParams {
  column: unknown;
  colDef: CompatColDef;
  api: unknown;
  context: unknown;
}

export interface CompatMenuItemsParams extends CompatMenuItemActionParams {
  defaultItems: string[];
  source: 'columnMenu' | 'columnsToolPanel' | 'columnChooser';
}

export interface CompatColumnMenuItemsParams extends Omit<CompatMenuItemsParams, 'colDef'> {
  columnGroup: null;
}

export type CompatMenuItemList = Array<string | CompatMenuItemDef>;

export interface CompatColumnChooserParams {
  suppressColumnFilter?: boolean;
  suppressColumnSelectAll?: boolean;
  suppressColumnExpandAll?: boolean;
  contractColumnSelection?: boolean;
  suppressSyncLayoutWithGrid?: boolean;
  columnLayout?: unknown;
  [key: string]: unknown;
}

// Mirrors the 37.0.0 PostProcessPopupParams key set for column surfaces.
// rowNode/tooltipLocation/tooltipPosition are always present as keys but
// undefined for columnMenu/columnChooser and null for subMenu; chooser and
// keyboard/hover submenu opens leave mouseEvent undefined, while a root menu
// opened without a pointer gesture passes null.
export interface CompatPostProcessPopupParams {
  type: 'columnMenu' | 'columnChooser' | 'subMenu' | 'contextMenu';
  ePopup: HTMLElement;
  eventSource: HTMLElement | null;
  mouseEvent?: MouseEvent | null | undefined;
  rowNode?: unknown;
  tooltipLocation?: unknown;
  tooltipPosition?: unknown;
  column: unknown;
  api: unknown;
  context: unknown;
  [key: string]: unknown;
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
  initialWidth?: number;
  minWidth?: number;
  maxWidth?: number;
  sortable?: boolean;
  // Mirrors the v37 ColDef.pinned contract (boolean | 'left' | 'right' | null);
  // null and undefined both mean unpinned at runtime.
  pinned?: boolean | 'left' | 'right' | null;
  children?: readonly CompatColDef[];
  groupId?: string;
  // A getter overrides field-based display for the column, including the
  // baseline value recorded by a staged batch edit.
  valueGetter?: (params: CompatValueGetterParams) => unknown;
  // Returning null excludes the cell from find matching, mirroring v37.
  getFindText?: (params: CompatGetFindTextParams) => string | null;
  // v37 editable accepts a static flag or a per-cell callback; the callback
  // params omit node/column beans because the compat facade has neither.
  editable?: boolean | ((params: CompatEditableParams) => boolean);
  // Column menu and chooser surface (M7).
  // null falls back to initialHide during initialization but explicitly shows
  // an existing column during reactive definition synchronization.
  hide?: boolean | null;
  initialHide?: boolean;
  lockVisible?: boolean;
  lockPosition?: boolean | 'left' | 'right';
  lockPinned?: boolean;
  suppressMovable?: boolean;
  suppressAutoSize?: boolean;
  suppressHeaderMenuButton?: boolean;
  suppressHeaderContextMenu?: boolean;
  initialPinned?: boolean | 'left' | 'right' | null;
  sort?: 'asc' | 'desc' | null;
  initialSort?: 'asc' | 'desc';
  sortIndex?: number | null;
  initialSortIndex?: number | null;
  sortingOrder?: Array<'asc' | 'desc' | null>;
  unSortIcon?: boolean;
  resizable?: boolean;
  columnMenuItems?: CompatMenuItemList | ((params: CompatColumnMenuItemsParams) => CompatMenuItemList | undefined);
  mainMenuItems?: CompatMenuItemList | ((params: CompatColumnMenuItemsParams) => CompatMenuItemList | undefined);
  columnChooserParams?: CompatColumnChooserParams;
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
  // Column menu and chooser surface (M7).
  columnMenu?: 'new' | 'legacy';
  suppressMenuHide?: boolean;
  suppressHeaderContextMenu?: boolean;
  suppressScrollWhenPopupsAreOpen?: boolean;
  popupParent?: HTMLElement | null;
  autoSizePadding?: number;
  skipHeaderOnAutoSize?: boolean;
  sortingOrder?: Array<'asc' | 'desc' | null>;
  getColumnMenuItems?: (params: CompatMenuItemsParams) => Array<string | CompatMenuItemDef> | undefined;
  getMainMenuItems?: (params: CompatMenuItemsParams) => Array<string | CompatMenuItemDef> | undefined;
  postProcessPopup?: (params: CompatPostProcessPopupParams) => void;
  onColumnMenuVisibleChanged?: (event: Record<string, unknown>) => void;
  onColumnVisible?: (event: Record<string, unknown>) => void;
  onColumnPinned?: (event: Record<string, unknown>) => void;
  onColumnMoved?: (event: Record<string, unknown>) => void;
  onColumnResized?: (event: Record<string, unknown>) => void;
  onSortChanged?: (event: Record<string, unknown>) => void;
  onColumnEverythingChanged?: (event: Record<string, unknown>) => void;
  onColumnHeaderContextMenu?: (event: Record<string, unknown>) => void;
  onColumnsReset?: (event: Record<string, unknown>) => void;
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
  getAllDisplayedColumns?: () => Array<{ getId(): string }>;
  [name: string]: ((...args: unknown[]) => unknown) | undefined;
}
