import React, { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useState } from 'react';
import { indexCellSpans, mergeAnchor } from '../engine/cell-spans';
import type { ColumnPlacement } from '../engine/column-order';
import { pruneSyntheticColumnWidth } from '../engine/column-width';
import { columnAt, columnWindow, leadingColumnIndex, revealRowOffset, rowWindow } from '../engine/geometry';
import { variableRowAt, variableRowWindow } from '../engine/row-layout';
import type { CellPoint } from '../engine/selection';
import { stepPastDetail } from '../engine/sheet-rows';
import { PinnedRows, TreeControls, useRowModel } from './advanced-rows'; import { basicBlur, basicFocus, basicGuard, basicKeyDown, basicPointerDown, basicRowsChanged } from './basic-keyboard';
import { useColumns } from './columns';
import { useGridBatch } from './grid-batch';
import { useGridRowEdit } from './grid-row-edit';
import { HeaderRows, HEADER_HEIGHT } from './header';
import { useRows } from './row-data';
import { useRowReordering } from './row-reordering';
import { ROW_NUMBER_COLUMN_ID } from './row-number';
import { useSpreadsheet } from './spreadsheet';
import { useViewport, useReveal } from './viewport';
import { useVisibleRowIds } from './visible-row-ids';
import type { BatchStartTarget, GridProps } from './types';

const EMPTY = [] as const;

export function Grid<T>(props: GridProps<T>) {
  const { columns, label, height = 400, rowHeight = 36, sorting, onSortChange, source } = props;
  const { rows, nodes, offsets, sheetRows, active: expanded, toggle } = useRowModel(props, rowHeight);
  const pinnedTop = props.pinnedTopRows ?? EMPTY;
  const pinnedBottom = props.pinnedBottomRows ?? EMPTY;
  const gridData = nodes ? { ...props, rows, getRowId: (row: T, index: number) => nodes[index]?.id ?? props.getRowId(row, index) } : props;
  const [localWidths, setLocalWidths] = useState<Record<string, number>>({}); const widths = props.columnWidths ?? localWidths;
  const reorder = typeof props.columnReordering === 'object' ? props.columnReordering : undefined;  const orderControlled = reorder?.order !== undefined;
  const changeOrder = reorder?.onOrderChange;
  const [localOrder, setLocalOrder] = useState(reorder?.defaultOrder ?? EMPTY);
  const { table, headers, layout, columnsById, moves } = useColumns(columns, widths,
    props.columnReordering ? reorder?.order ?? localOrder : undefined);
  useEffect(() => {
    setLocalWidths(prev => pruneSyntheticColumnWidth(
      prev, layout.boxes.some(box => box.id === ROW_NUMBER_COLUMN_ID), ROW_NUMBER_COLUMN_ID));
  }, [layout]);
  const changeWidth = useCallback((id: string, width: number, finished: boolean) => {
    const next = { ...widths, [id]: width };
    if (props.columnWidths === undefined) setLocalWidths(next);
    props.onColumnWidthsChange?.(next, { id, width, finished });
  }, [widths, props.columnWidths, props.onColumnWidthsChange]);
  const { element, ref, viewport, onScroll } = useViewport(height);
  const headerReorder = useMemo(() => moves && {
    model: moves, layout, scroller: element, labels: reorder?.labels,
    change(next: readonly string[], sourceId: string, placement: ColumnPlacement) {
      if (!orderControlled) setLocalOrder(next);
      changeOrder?.(next, sourceId, placement);
    },
  }, [moves, layout, element, reorder?.labels, orderControlled, changeOrder]);
  const viewColumnIds = useMemo(() => layout.boxes.map(box => box.id), [layout]); const headerCount = headers.rowCount;
  const dragViewport = { scroller: element, top: headerCount * HEADER_HEIGHT + pinnedTop.length * rowHeight, bottom: pinnedBottom.length * rowHeight };  const pinnedCount = pinnedTop.length + pinnedBottom.length;
  const availableHeight = Math.max(1, viewport.height - dragViewport.top - dragViewport.bottom);
  const dataIndex = headerCount + pinnedTop.length + 1;
  const length = source?.length ?? rows.length;
  const bodyWindow = (overscan: number, scrollTop = viewport.top) => offsets ? variableRowWindow(offsets, availableHeight, scrollTop, overscan)
    : rowWindow(length, rowHeight, availableHeight, scrollTop, overscan);
  const range = bodyWindow(3); const offsetAt = (index: number) => offsets?.[index] ?? index * rowHeight;
  const boxes = useMemo(
    () => columnWindow(layout, viewport.left, viewport.width, 40),
    [layout, viewport.left, viewport.width],
  );
  const visible = useRows(gridData, range, boxes.map(box => box.id)); useVisibleRowIds(props.onVisibleRowIdsChange, source, props.onVisibleRowIdsChange && bodyWindow(0), visible, nodes);
  const spans = source ? EMPTY : props.cellSpans ?? EMPTY;
  const merges = useMemo(() => indexCellSpans(spans, length, layout), [spans, length, layout]);
  const end = visible.start + visible.rows.length;  const overlays = useMemo(() => merges.window(visible.start, end, boxes), [merges, visible.start, end, boxes]);

  function entryCell(): CellPoint | undefined {
    if (!props.spreadsheet) return;
    const { start, end } = bodyWindow(0);
    const column = columnAt(layout, viewport.left, viewport.width, 0);
    const box = column && boxes.find(candidate => candidate.id === column.id);
    if (!box) return;
    for (let row = Math.max(start, visible.start); row < end; row++) {
      if (visible.rows[row - visible.start] && !nodes?.[row]?.detail) return { row, column: box.index };
    }
  }

  function ensureRow(row: number, position?: number) {
    if (!element) return;
    const height = Math.max(1, element.clientHeight - dragViewport.top - dragViewport.bottom);
    element.scrollTop = revealRowOffset(offsetAt(row), offsetAt(row + 1), offsetAt(length), height, element.scrollTop, position);
  }

  function ensure(point: CellPoint) {
    ensureRow(point.row);
    const box = layout.boxes[point.column];
    if (box) ensureColumnVisible(box.id);
  }

  function ensureColumnVisible(columnId?: string, position?: number) {
    if (!element) return;
    const box = layout.boxes.find(candidate => candidate.id === columnId);
    if (!box || box.pin) return;
    const left = element.scrollLeft + layout.left;
    const right = element.scrollLeft + element.clientWidth - layout.right;
    const leading = box.start - layout.left;
    const trailing = box.start + box.width - element.clientWidth + layout.right;
    const target = position === undefined ? undefined : leading + (trailing - leading) * position;
    if (target !== undefined) element.scrollLeft = target;
    else if (box.start < left) element.scrollLeft = leading;
    else if (box.start + box.width > right) element.scrollLeft = Math.min(leading, trailing);
  }

  const reveal = useReveal((index, columnId, rowPosition, columnPosition) => {
    if (index !== null) ensureRow(index, rowPosition);
    ensureColumnVisible(columnId, columnPosition);
  });
  function indexAt(y: number) {
    if (!element) return;
    const window = bodyWindow(0, element.scrollTop);
    const position = offsetAt(window.start) + element.scrollTop - window.top + y;
    const row = offsets ? variableRowAt(offsets, position) : Math.floor(position / rowHeight);
    if (row >= 0 && row < length && !nodes?.[row]?.detail) return row;
  }

  function rowPosition(index: number) {
    if (index < 0 || index >= length || nodes?.[index]?.detail) return;
    if (!source) return { id: gridData.getRowId(rows[index]!, index), index };
    const row = visible.rows[index - visible.start];
    if (row) return { id: row.id, index };
  }

  const rowMove = useRowReordering({
    ...dragViewport, view: source, rowAt: rowPosition, indexAt, reveal: ensureRow,
    change: props.onRowMove, labels: props.rowLabels,
    neighbor(index, direction) {
      const target = { row: index + direction, column: 0 };
      const next = sheetRows && target.row >= 0 && target.row < length
        ? stepPastDetail({ row: index, column: 0 }, target, sheetRows, false) : target;
      if (next) return rowPosition(next.row);
    },
  });
  const firstDataIndex = layout.boxes.find(box => box.id !== ROW_NUMBER_COLUMN_ID)?.index ?? 0;
  const leadingMoveColumn = props.onRowMove
    && leadingColumnIndex(layout, boxes, viewport.left, viewport.width, ROW_NUMBER_COLUMN_ID);

  // Forward constraint: entry/pointAt/canFocus must exclude the row-number
  // column once spreadsheet ranges ship — docs/parity/row-numbers-notes.md §3.8.
  const sheet = useSpreadsheet(gridData, {
    rows: length, columns: viewColumnIds, merges, sheetRows,
    drag: {
      ...dragViewport, horizontal: { left: layout.left, right: layout.right },
      pointAt(x, y) {
        if (!element) return;
        const column = columnAt(layout, element.scrollLeft, element.clientWidth, x);
        const row = indexAt(y);
        if (!column || row === undefined) return;
        const point = { row, column: column.index };
        return mergeAnchor(point, merges.at(point));
      },
    },
    page: Math.max(1, Math.floor(availableHeight / rowHeight)),
    entry: entryCell,
    canFocus({ row, column }) { return row >= 0 && row < length && !!layout.boxes[column] && !nodes?.[row]?.detail; },
    rowAt(point) {
      const index = point.row;
      if (nodes?.[index]?.detail) return undefined;
      const row = visible.rows[index - visible.start];
      if (row) return row;
      const merge = merges.at(point);
      if (merge && overlays.mounted.has(merge)) return { id: gridData.getRowId(rows[index]!, index), value: rows[index]! };
      return undefined;
    },
    ensure,
    restore(point, merge) {
      if (merge) {
        const { start, end } = bodyWindow(0);
        if (merge.row < end && merge.row + merge.rows > start
          && columnWindow(layout, viewport.left, viewport.width, 0).some(box =>
            box.index >= merge.column.index && box.index < merge.column.index + merge.columns)) return;
      }
      ensure(point);
    },
  });
  const { active, activeMerge } = sheet;
  const activeMounted = active && (activeMerge ? overlays.mounted.has(activeMerge)
    : visible.rows[active.row - visible.start] && !nodes?.[active.row]?.detail && boxes.some(box => box.index === active.column));
  const activeId = active && activeMounted ? sheet.cellId(active) : undefined;

  const batchApi = useGridBatch(props, {
    columnsById,
    pinnedTop,
    pinnedBottom,
    mountedBodyRow: index => visible.rows[index - visible.start],
    revealRow: ensureRow,
    revealColumn: ensureColumnVisible,
  });
  const rowApi = useGridRowEdit(props, {
    columnsById, visibleColumnIds: viewColumnIds, bodyLength: length, pinnedTop, pinnedBottom,
    mountedBodyRow: index => visible.rows[index - visible.start], revealRow: ensureRow,
    bodyRowAt: index => {
      const value = rows[index];
      if (nodes?.[index]?.detail || value === undefined) return undefined;
      return { id: gridData.getRowId(value, index), value };
    },
  });
  useLayoutEffect(() => { if (!sheet.enabled && !rowApi.enabled && element) basicRowsChanged(element, headers, length, ensureColumnVisible, ensureRow, pinnedTop.length, pinnedBottom.length); });
  useImperativeHandle(props.handle, () => ({
    table,
    scrollToRow: reveal,
    ...(props.batchEdit ? { batch: {
      startEditingCell: batchApi.startEditingCell,
      stopEditing: (cancel?: boolean) => batchApi.stopEditing(cancel),
      isEditing: (target?: BatchStartTarget) => batchApi.isEditing(target),
    } } : {}),
    ...(props.rowEdit ? { rowEdit: {
      startEditingCell: rowApi.startEditingCell,
      stopEditing: (cancel?: boolean) => rowApi.stopEditing(cancel),
      isEditing: rowApi.isEditing,
    } } : {}),
  }), [table, element, length, rowHeight, availableHeight, offsets, reveal, props.batchEdit, props.rowEdit, batchApi, rowApi]);

  return (<>
    <div
      className={['og-grid', props.className].filter(Boolean).join(' ')}
      role={props.getChildren || source?.tree ? 'treegrid' : 'grid'} aria-label={label}
      aria-rowcount={length + headerCount + pinnedCount} aria-colcount={layout.boxes.length} style={props.style}
      {...(sheet.enabled && {
        tabIndex: 0, 'aria-activedescendant': activeId, 'aria-multiselectable': true,
        onFocus: sheet.focus, onKeyDown: sheet.keydown, onCopy: sheet.copyCells, onPaste: sheet.pasteCells,
      })}
      {...(props.rowEdit && { onPointerDown: rowApi.rootPointerDown })}
      {...(!sheet.enabled && !rowApi.enabled && { onBlur: basicBlur, onFocus: (event: React.FocusEvent<HTMLElement>) => { const target = event.target as HTMLElement & { __ogR?: 1 }; if (target.__ogR) basicFocus(target); }, onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => basicKeyDown(event, headers, length, ensureColumnVisible, ensureRow, pinnedTop.length, pinnedBottom.length), onPointerDown: (event: React.PointerEvent<HTMLElement>) => basicPointerDown(event.currentTarget) })}
      {...((sheet.enabled || props.onRowMove) && {
        onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => { rowMove.move(event); sheet.move(event); },
        onPointerUp: (event: React.PointerEvent<HTMLDivElement>) => { rowMove.end(event); sheet.end(event); },
        onPointerCancel: (event: React.PointerEvent<HTMLDivElement>) => { rowMove.cancel(event); sheet.cancelGesture(event); },
        onLostPointerCapture: (event: React.PointerEvent<HTMLDivElement>) => { rowMove.cancel(event); sheet.cancelGesture(event); },
      })}
    >
      <div className="og-scroll" data-og-scroll=""
        ref={ref} onScroll={onScroll} style={{ maxHeight: height }} tabIndex={rowApi.enabled ? undefined : -1}>
        <div className="og-canvas" style={{ width: layout.total, minWidth: '100%' }}>{!sheet.enabled && !rowApi.enabled && <span {...basicGuard('top', headers, length, pinnedTop.length, pinnedBottom.length, ensureColumnVisible, ensureRow)} />}
          <div className="og-sticky-top">
            <HeaderRows headers={headers} boxes={boxes} columns={columnsById}
              sorting={sorting ?? EMPTY} onSort={onSortChange} onWidth={changeWidth}
              reorder={headerReorder} headerMenu={props.headerMenu} headerRowEdit={rowApi.enabled ? rowApi.headerProps : undefined} />
            <PinnedRows rows={pinnedTop} side="top" loadIndex={headerCount + 1} height={rowHeight} basic={!sheet.enabled && !rowApi.enabled}
              boxes={boxes} columns={columnsById} getId={props.getRowId} batch={batchApi.pinnedBatch} rowEdit={rowApi.pinnedRowEdit} />
          </div>
          <div className="og-body" role="rowgroup" style={{ height: range.height }}>
            {visible.rows.map((row, ordinal) => {
              if (!row) return null;
              const rowIndex = visible.start + ordinal;
              const offset = offsetAt(rowIndex);
              const top = range.top + offset - offsetAt(range.start);
              const height = offsetAt(rowIndex + 1) - offset;
              const node = nodes?.[rowIndex];
              const tree = row.tree ?? (node && {
                depth: node.depth, ...(node.branch && { branch: { expanded: expanded.has(node.id), toggle: () => toggle(node.id) } }),
              });
              if (node?.detail) return <div key={row.id} className="og-row og-detail-row" role="row" aria-rowindex={rowIndex + dataIndex} style={{ top, height }}>
                <div role="gridcell" aria-colspan={layout.boxes.length} style={{ left: viewport.left, width: viewport.width }}>{props.renderDetail?.(row.value)}</div>
              </div>;
              const gripColumn = leadingMoveColumn !== undefined && boxes.find(box => {
                const overlay = overlays.cells.get(rowIndex)?.get(box.index);
                return box.index >= leadingMoveColumn && (!overlay || overlay.active && overlay.merge.row === rowIndex);
              })?.id;
              return <div key={row.id} className={rowMove.drop === rowIndex ? 'og-row og-row-drop' : 'og-row'} role="row" aria-rowindex={rowIndex + dataIndex}
                aria-level={tree && (props.getChildren || source?.tree) ? tree.depth + 1 : undefined}
                aria-expanded={tree?.branch?.expanded} aria-busy={row.tree?.branch?.pending || undefined}
                data-og-row-index={rowIndex} style={{ top, height }}
              >
                {boxes.map(box => {
                  const overlay = overlays.cells.get(rowIndex)?.get(box.index);
                  if (overlay && !overlay.active) return null;
                  const merge = overlay?.merge;
                  const index = merge?.row ?? rowIndex;
                  const rendered = merge?.column ?? box;
                  const point = { row: index, column: rendered.index };
                  const column = columnsById.get(rendered.id);
                  const cellRow = index === rowIndex ? row : { id: gridData.getRowId(rows[index]!, index), value: rows[index]! };
                  const selected = sheet.enabled && sheet.selected(point);
                  const editing = sheet.editing?.row.id === cellRow.id && sheet.editing.columnId === rendered.id;
                  const batchPending = batchApi.enabled ? batchApi.pendingOf(cellRow.id, rendered.id) : undefined;
                  const batchEditing = batchApi.isBodyCellEditing(cellRow.id, rendered.id);
                  const cellId = sheet.enabled ? sheet.cellId(point) : undefined;
                  const mergedBounds = overlay && {
                    left: overlay.left, width: overlay.merge.width, top: offsetAt(index) - offset, height: offsetAt(index + overlay.merge.rows) - offsetAt(index),
                  };
                  let editor = editing && sheet.renderEditor();
                  if (editing && mergedBounds) {
                    const cellTop = top + mergedBounds.top;
                    const centerLeft = viewport.left + layout.left;
                    const centerRight = viewport.left + viewport.width - layout.right;
                    const paneLeft = rendered.pin === 'left' ? viewport.left : rendered.pin === 'right' ? centerRight : centerLeft;
                    const paneRight = rendered.pin === 'left' ? centerLeft : rendered.pin === 'right' ? viewport.left + viewport.width : centerRight;
                    const left = Math.max(0, Math.max(viewport.left, paneLeft) - mergedBounds.left);
                    const insetTop = Math.max(0, viewport.top - cellTop);
                    const width = Math.max(0, Math.min(mergedBounds.width, paneRight - mergedBounds.left) - left);
                    const height = Math.max(0, Math.min(rowHeight, mergedBounds.height - insetTop, viewport.top + availableHeight - cellTop - insetTop));
                    editor = <div style={{ position: 'absolute', left, top: insetTop, width, height }}>{editor}</div>;
                  }
                  const rowCell = rowApi.enabled ? rowApi.cellProps(cellRow, index, rendered.id) : undefined;
                  return <div
                    key={box.id} ref={rowCell?.ref}
                    className={['og-cell', merge && 'og-cell-merged', !merge && column?.cellClass,
                      batchPending !== undefined && 'og-cell-batch-edit'].filter(Boolean).join(' ')}
                    role={!merge && column?.cellRole ? column.cellRole : 'gridcell'} aria-colindex={rendered.index + 1}
                    aria-rowindex={merge && index + dataIndex} aria-rowspan={merge?.rows} aria-colspan={merge?.columns}
                    data-og-col-id={rendered.id} data-og-pinned={rendered.pin ?? undefined} data-og-align={column?.align}
                    data-og-batch-edit={batchPending !== undefined ? '' : undefined}
                    data-og-row-editing={rowCell?.editing && rowCell.editor ? '' : undefined}
                    style={mergedBounds ?? { left: box.start, width: box.width }}
                    {...(sheet.enabled && {
                      id: cellId, 'aria-selected': selected, 'data-og-selected': selected || undefined,
                      'data-og-active': cellId === activeId || undefined,
                      'data-og-editing': editing || undefined, 'data-og-fill': sheet.filled(point) || undefined,
                      onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => sheet.begin(event, point),
                      onDoubleClick: (event: React.MouseEvent<HTMLDivElement>) => sheet.doubleClick(event, point, cellRow),
                      onContextMenu: (event: React.MouseEvent<HTMLDivElement>) => sheet.context(event, point),
                    })}
                    {...(!sheet.enabled && !rowCell && {
                      onPointerDown: event => { if (editing || batchEditing) return; basicFocus(event.currentTarget); event.currentTarget.focus({ preventScroll: true }); },
                      tabIndex: -1,
                      ...(props.batchEdit && { onDoubleClick: () => batchApi.openEditor({ row: cellRow.value, rowId: cellRow.id, rowIndex: index, columnId: rendered.id }) }),
                    })}
                    {...(rowCell && {
                      onPointerDown: rowCell.onPointerDown,
                      ...(!sheet.enabled && { onDoubleClick: rowCell.onDoubleClick }),
                      ...(rowCell.tabIndex !== undefined && { tabIndex: rowCell.tabIndex }),
                      ...(rowCell.onKeyDown && { onKeyDown: rowCell.onKeyDown }),
                    })}
                  >
                    {editing ? editor
                      : batchEditing ? batchApi.renderEditor()
                        : rowCell?.editor ? rowCell.editor
                          : <>
                            {rendered.index === firstDataIndex && tree && <TreeControls tree={tree} labels={props.rowLabels} />}
                            {gripColumn === box.id && <button type="button" tabIndex={-1} className="og-row-trigger og-row-grip"
                              {...rowMove.grip({ id: row.id, index: rowIndex })}>⋮⋮</button>}
                            {batchPending !== undefined ? batchPending : column?.value?.(cellRow.value, index, cellRow.id)}
                          </>}
                    {sheet.enabled && !editing && sheet.canFill(point) && <button type="button" className="og-fill-handle" aria-label={sheet.labels.fill} tabIndex={-1} onPointerDown={event => sheet.begin(event, point, true)} />}
                  </div>;
                })}
              </div>;
            })}
          </div>
          <PinnedRows rows={pinnedBottom} side="bottom" loadIndex={dataIndex + length} height={rowHeight} basic={!sheet.enabled && !rowApi.enabled} boxes={boxes} columns={columnsById} getId={props.getRowId} batch={batchApi.pinnedBatch} rowEdit={rowApi.pinnedRowEdit} />{!sheet.enabled && !rowApi.enabled && <span {...basicGuard('bottom', headers, length, pinnedTop.length, pinnedBottom.length, ensureColumnVisible, ensureRow)} />}
        </div>
      </div>
      {props.onRowMove && <span role="status" className="og-row-announcement">{rowMove.announcement}</span>}
    </div>
    {sheet.status}{sheet.menu}
  </>);
}
