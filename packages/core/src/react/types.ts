import type { ColumnDef, Table } from '@tanstack/table-core';
import type { CSSProperties, Key, MouseEvent, ReactNode, Ref } from 'react';
import type { BatchEditChange, BatchEditSession } from '../engine/batch-edit';
import type { EditorStopFlavor } from '../engine/batch-controller';
import type { RowEditColumnSpec, RowEditResult, RowEditSession } from '../engine/row-edit';
import type { CellValue, RangeStats, SortColumn, ViewportRange } from '../engine/protocol';
import type { CellSpan } from '../engine/cell-spans';
import type { ColumnPlacement } from '../engine/column-order';
import type { SpreadsheetOptions } from './sheet-types';

export type ColumnEditorValues<T> =
  | readonly CellValue[]
  | ((row: T, search: string) => CellValue[] | Promise<CellValue[]>);

// Neutral picker descriptor; framework-specific column tokens are translated
// into this shape at the compatibility seam. `select` opens collapsed with a
// non-virtualized list, `rich-select` opens expanded with a virtualized one.
// Async editors resolve options per keystroke through the values callback's
// search argument instead of loading the list on open.
export interface ColumnEditor<T> {
  type: 'rich-select' | 'select';
  values: ColumnEditorValues<T>;
  allowTyping?: boolean;
  async?: boolean;
  cellHeight?: number;
  valueListMaxHeight?: number;
}

export interface GridColumn<T> {
  id: string;
  header: ReactNode;
  headerActions?: ReactNode;
  value?(row: T, index: number, rowId?: Key): ReactNode;
  columns?: readonly GridColumn<T>[];
  width?: number;
  align?: 'left' | 'center' | 'right';
  minWidth?: number;
  maxWidth?: number;
  sortable?: boolean;
  reorderable?: boolean;
  // False hides header move affordances without fixing the column's order slot.
  draggable?: boolean;
  // Defaults to resizable; an explicit false removes the header size handle.
  resizable?: boolean;
  pin?: 'left' | 'right';
  editor?: ColumnEditor<T>;
  // Optional per-column DOM hooks; synthetic columns (e.g. the row-numbers
  // column) use them to publish stable class/role contracts without forking
  // the shared cell/header renderers.
  cellClass?: string;
  headerClass?: string;
  cellRole?: string;
  headerAriaLabel?: string;
  tanstack?: Partial<ColumnDef<T, unknown>>;
}

export interface GridRow<T> {
  id: Key;
  value: T;
  tree?: GridRowTree;
}

export interface GridRowTree {
  depth: number;
  branch?: {
    expanded: boolean;
    pending?: boolean;
    toggle(): void;
    retry?: () => void;
  };
}

export interface GridTreeViewport<T> {
  peek(start: number, end: number, columnIds: readonly string[]): readonly (GridRow<T> | undefined)[];
  read(start: number, end: number, columnIds: readonly string[], signal?: AbortSignal): Promise<readonly (GridRow<T> | undefined)[]>;
}

export interface GridRowSource<T> {
  length: number;
  read(start: number, end: number, columnIds: readonly string[], signal?: AbortSignal): Promise<readonly GridRow<T>[]>;
  summarize?(ranges: readonly ViewportRange[], signal?: AbortSignal): Promise<RangeStats>;
  tree?: GridTreeViewport<T>;
}

export interface GridHandle<T> {
  table: Table<T>;
  scrollToRow(index: number | null, columnId?: string, rowPosition?: number, columnPosition?: number): void;
  batch?: GridBatchHandle;
  rowEdit?: GridRowEditHandle;
}

export interface BatchEditLocation {
  rowIndex: number;
  rowPinned?: 'top' | 'bottom';
}

export interface BatchStartTarget extends BatchEditLocation {
  columnId: string;
  // v37 StartEditingCellParams.key: a typed character that opens the editor
  // pre-filled instead of replacing the whole value through typing.
  key?: string;
}

export interface BatchEditorTarget<T> extends BatchEditLocation {
  row: T;
  rowId: Key;
  columnId: string;
  // Undefined when the row has no such field (probe16), distinct from a null.
  value: CellValue | undefined;
  initialText?: string;
  // A one-shot values source resolved during the open preflight; the picker
  // seeds from this list (or the carried promise) instead of invoking the
  // source again, keeping one source call per open.
  prefetchedOptions?: readonly CellValue[] | Promise<readonly CellValue[]>;
}

export interface BatchEditConfig<T, TMeta = unknown> {
  session: BatchEditSession<TMeta>;
  value(row: T, columnId: string): CellValue | undefined;
  canEdit?(target: BatchEditorTarget<T>): boolean;
  describe(target: BatchEditorTarget<T>): TMeta;
  // Fires when the first editor of a session opens, before onEditorOpen for
  // that same opening.
  onEngage?(): void;
  onEditorOpen?(target: BatchEditorTarget<T>): void;
  // typed = the newValue candidate at close (discarded editor text on cancel);
  // undefined on a normal cancel, an emptied retarget box, or a missing-field
  // save that produced no edit (a parse-failed save degrades to cancel carrying
  // the raw text, which the controller still emits as no newValue).
  // baseline = the session-start value for a staged cell, else the cell value.
  // displayValue = the stopped event's `value` scalar for cancel/retarget: the
  // opened value on an emptied box, else the coerced editor text; absent on
  // save/session-end, which derive `value` from typed or the baseline.
  // The flavor distinguishes save, Esc-cancel, same-tick retarget and the
  // session teardown close, each with its own stopped-event payload shape.
  onEditorClose?(
    target: BatchEditorTarget<T>,
    flavor: EditorStopFlavor,
    typed: CellValue | undefined,
    baseline: CellValue | undefined,
    displayValue?: CellValue | undefined,
  ): void;
  // Editors saved while no session is active commit immediately instead of
  // staging, mirroring ordinary inline cell editing.
  onImmediateCommit?(change: BatchEditChange<TMeta>): void;
  // Subscribes a hook fired while session state is still intact, immediately
  // before commit/cancel teardown, so an open editor can stage or discard
  // itself through the still-live session.
  registerBeforeEnd?(hook: (commit: boolean) => void): () => void;
  // Parks an editor stop payload for the controller to emit at the contract
  // position in the commit/cancel event sequence.
  queueEditorStop?(
    target: BatchEditorTarget<T>,
    flavor: EditorStopFlavor,
    typed: CellValue | undefined,
    baseline: CellValue | undefined,
  ): void;
}

export interface GridBatchHandle {
  startEditingCell(target: BatchStartTarget): boolean;
  stopEditing(cancel?: boolean): void;
  isEditing(target?: BatchStartTarget): boolean;
}

export interface PinnedRowsBatch<T> {
  pendingOf(rowId: Key, columnId: string, rowPinned?: 'top' | 'bottom'): CellValue | undefined;
  editing: BatchEditorTarget<T> | undefined;
  openEditor(target: Omit<BatchEditorTarget<T>, 'value'> & { value?: CellValue }): boolean;
  renderEditor(): ReactNode;
}

export interface RowEditStartTarget extends BatchEditLocation {
  // Focus column when the session opens. A non-editable id still starts the
  // row session; focus simply stays on that cell's DIV.
  columnId: string;
  // Printable-character seed for the focused editor.
  key?: string;
}

export interface RowEditOpenTarget<T> extends RowEditStartTarget {
  row: T;
  rowId: Key;
  // Survives only as the same-row restart discriminator (F22/F25): an API call
  // on the active row restarts the whole session while a gesture only moves
  // focus. Pointer teardown follows the unified numeric-index rule, not origin.
  origin?: 'api' | 'gesture';
  // Selection treatment when focus lands: 'end' parks the caret at the text
  // end (F2), 'keep' only focuses and leaves the input's existing selection
  // untouched (keyboard arrows retargeting the active row); absent selects all.
  selection?: 'end' | 'keep';
}

export interface RowEditCellRef<T> {
  row: T;
  rowId: Key;
  rowIndex: number;
  rowPinned?: 'top' | 'bottom';
  columnId: string;
}

export interface RowEditConfig<T> {
  session: RowEditSession;
  // Editable column specs in column order for the concrete row; valueGetter-only
  // columns appear here without a field.
  columnsFor(target: RowEditOpenTarget<T>): RowEditColumnSpec[];
  // Dialect lifecycle wiring; the core hook owns session state and ordering.
  onStart?(target: RowEditOpenTarget<T>, columns: readonly RowEditColumnSpec[]): void;
  onCommit?(result: RowEditResult, target: RowEditOpenTarget<T>): void;
  onCancel?(result: RowEditResult, target: RowEditOpenTarget<T>): void;
}

export interface GridRowEditHandle {
  startEditingCell(target: RowEditStartTarget): boolean;
  stopEditing(cancel?: boolean): void;
  isEditing(target?: RowEditStartTarget): boolean;
}

// Cell-level bridge consumed by both body and pinned row renderers.
export interface PinnedRowsRowEdit<T> {
  isRowEditing(rowId: Key, side: 'top' | 'bottom'): boolean;
  openRow(target: RowEditOpenTarget<T>): boolean;
  renderCellEditor(ref: RowEditCellRef<T>): ReactNode;
  cellHandlers(ref: RowEditCellRef<T>): {
    onDoubleClick(): void;
    onPointerDown(): void;
    tabIndex?: number;
    onKeyDown?: (event: React.KeyboardEvent<HTMLDivElement>) => void;
    focusRef?: (node: HTMLDivElement | null) => void;
  };
}

export interface ColumnReorderingOptions {
  order?: readonly string[];
  defaultOrder?: readonly string[];
  onOrderChange?(order: readonly string[], sourceId?: string, placement?: ColumnPlacement): void;
  labels?: {
    move?(header: string): string;
    picked?(header: string): string;
    moved?(header: string, target: string, side: 'before' | 'after'): string;
  };
}

export interface HeaderMenuButtonState {
  // suppressHeaderMenuButton removes the button element entirely.
  suppressed: boolean;
  // suppressMenuHide:false leaves the element in-DOM but opacity 0 until hover.
  alwaysVisible: boolean;
  // Drives the open marker while this column's popup is showing.
  open: boolean;
}

// Presenter-level seam for header popups. Core never builds menu contents:
// the compatibility layer supplies button state and the open gestures, and
// hosts the popup itself so core stays free of dialect vocabulary.
export interface HeaderMenuSeam {
  // Undefined return means the header carries no menu button.
  buttonState?(id: string): HeaderMenuButtonState | undefined;
  onOpen?(id: string, anchor: HTMLElement, restoreTarget: HTMLElement): void;
  onContextMenu?(id: string, event: MouseEvent<HTMLElement>, restoreTarget: HTMLElement): void;
  autoSize?(id: string): void;
}

export interface ColumnWidthInteraction {
  id: string;
  width: number;
  finished: boolean;
}

export interface GridProps<T> {
  rows?: readonly T[];
  source?: GridRowSource<T>;
  columns: readonly GridColumn<T>[];
  getRowId(row: T, index: number): Key;
  onVisibleRowIdsChange?(ids: readonly Key[]): void;
  label?: string;
  spreadsheet?: SpreadsheetOptions<T>;
  batchEdit?: BatchEditConfig<T, unknown>;
  rowEdit?: RowEditConfig<T>;
  height?: number;
  rowHeight?: number;
  getRowHeight?(row: T, index: number): number;
  pinnedTopRows?: readonly T[];
  pinnedBottomRows?: readonly T[];
  getChildren?(row: T): readonly T[];
  renderDetail?(row: T): ReactNode;
  detailHeight?: number;
  expanded?: readonly Key[];
  defaultExpanded?: readonly Key[];
  onExpandedChange?(ids: readonly Key[]): void;
  cellSpans?: readonly CellSpan[];
  rowLabels?: {
    expand?: string;
    collapse?: string;
    retry?: string;
    drag?: string;
    picked?(position: number): string;
    moved?(from: number, to: number): string;
    cancelMove?: string;
  };
  onRowMove?(from: { id: Key; index: number }, to: { id: Key; index: number }): void;
  columnWidths?: Readonly<Record<string, number>>;
  onColumnWidthsChange?(widths: Record<string, number>, interaction: ColumnWidthInteraction): void;
  columnReordering?: boolean | ColumnReorderingOptions;
  headerMenu?: HeaderMenuSeam;
  sorting?: readonly SortColumn[];
  onSortChange?(sorting: readonly SortColumn[], sourceId?: string, multiSort?: boolean): void;
  onViewportError?(error: unknown): void;
  handle?: Ref<GridHandle<T>>;
  className?: string;
  style?: CSSProperties;
}
