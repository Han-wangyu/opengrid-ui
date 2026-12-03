import React, { useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { Key } from 'react';
import { columnWindow, physicalRowOffset, rowWindow } from '../engine/geometry';
import { variableRowOffset, variableRowWindow } from '../engine/row-layout';
import { PinnedRows, useRowModel } from './advanced-rows';
import { cellOverlays } from './cell-spans';
import { useColumns } from './columns';
import { HeaderRows, HEADER_HEIGHT } from './header';
import { useRows } from './row-data';
import { useSpreadsheet } from './spreadsheet';
import { useViewport } from './viewport';
import type { GridProps } from './types';

const EMPTY = [] as const;

export function Grid<T>(props: GridProps<T>) {
  const { columns, label, height = 400, rowHeight = 36, sorting, onSortChange, source } = props;
  const { rows, nodes, offsets, active: expanded, toggle } = useRowModel(props, rowHeight);
  const dragRow = useRef<{ id: Key; index: number }>();
  const pinnedTop = props.pinnedTopRows ?? EMPTY;
  const pinnedBottom = props.pinnedBottomRows ?? EMPTY;
  const gridData = nodes ? { ...props, rows, getRowId: (row: T, index: number) => nodes[index]?.id ?? props.getRowId(row, index) } : props;
  const [localWidths, setLocalWidths] = useState<Record<string, number>>({});
  const widths = props.columnWidths ?? localWidths;
  const reorder = typeof props.columnReordering === 'object' ? props.columnReordering : undefined;
  const orderControlled = reorder?.order !== undefined;
  const changeOrder = reorder?.onOrderChange;
  const [localOrder, setLocalOrder] = useState(reorder?.defaultOrder ?? EMPTY);
  const { table, layout, columnsById, moves } = useColumns(columns, widths,
    props.columnReordering ? reorder?.order ?? localOrder : undefined);
  const changeWidth = useCallback((id: string, width: number) => {
    const next = { ...widths, [id]: width };
    if (props.columnWidths === undefined) setLocalWidths(next);
    props.onColumnWidthsChange?.(next);
  }, [widths, props.columnWidths, props.onColumnWidthsChange]);

  const { element, ref, viewport, onScroll } = useViewport(height);
  const headerReorder = useMemo(() => moves && {
    model: moves, layout, scroller: element, labels: reorder?.labels,
    change(next: readonly string[]) {
      if (!orderControlled) setLocalOrder(next);
      changeOrder?.(next);
    },
  }, [moves, layout, element, reorder?.labels, orderControlled, changeOrder]);
  const viewColumnIds = useMemo(() => layout.boxes.map(box => box.id), [layout]);
  const headerCount = table.getHeaderGroups().length;
  const pinnedCount = pinnedTop.length + pinnedBottom.length;
  const availableHeight = Math.max(1, viewport.height - headerCount * HEADER_HEIGHT - pinnedCount * rowHeight);
  const dataIndex = headerCount + pinnedTop.length + 1;
  const length = source?.length ?? rows.length;
  const windowAt = (overscan: number) => offsets ? variableRowWindow(offsets, availableHeight, viewport.top, overscan)
    : rowWindow(length, rowHeight, availableHeight, viewport.top, overscan);
  const offsetAt = (index: number) => offsets?.[index] ?? index * rowHeight;
  const scrollAt = (index: number) => offsets ? variableRowOffset(index, offsets, availableHeight)
    : physicalRowOffset(index, length, rowHeight, availableHeight);
  const range = windowAt(3);
  const boxes = useMemo(
    () => columnWindow(layout, viewport.left, viewport.width, 40),
    [layout, viewport.left, viewport.width],
  );
  const visible = useRows(gridData, range, boxes.map(box => box.id));
  const overlays = cellOverlays(source ? EMPTY : props.cellSpans ?? EMPTY, visible.start, visible.start + visible.rows.length, length, layout.boxes, boxes);
  const sheet = useSpreadsheet(gridData, {
    rows: length, columns: viewColumnIds,
    page: Math.max(1, Math.floor(availableHeight / rowHeight)),
    rowAt: index => nodes?.[index]?.detail ? undefined : visible.rows[index - visible.start],
    ensure(point) {
      const vertical = windowAt(0);
      if (point.row < vertical.start || point.row >= vertical.end) element?.scrollTo({ top: scrollAt(point.row) });
      const box = layout.boxes[point.column];
      if (!element || !box || box.pin) return;
      const left = viewport.left + layout.leftWidth;
      const right = viewport.left + viewport.width - layout.rightWidth;
      if (box.start < left) element.scrollLeft = box.start - layout.leftWidth;
      else if (box.start + box.width > right) element.scrollLeft = box.start + box.width - viewport.width + layout.rightWidth;
    },
  });
  const active = sheet.active;
  const activeId = active && active.row >= visible.start && active.row < visible.start + visible.rows.length
    && boxes.some(box => box.index === active.column) ? sheet.cellId(active) : undefined;

  useImperativeHandle(props.handle, () => ({
    table,
    scrollToRow(index) { element?.scrollTo({ top: scrollAt(index) }); },
  }), [table, element, length, rowHeight, availableHeight, offsets]);

  return (<>
    <div
      className={['og-grid', props.className].filter(Boolean).join(' ')}
      role={props.getChildren ? 'treegrid' : 'grid'} aria-label={label}
      aria-rowcount={length + headerCount + pinnedCount} aria-colcount={layout.boxes.length} style={props.style}
      {...(sheet.enabled && {
        tabIndex: 0, 'aria-activedescendant': activeId, 'aria-multiselectable': true,
        onKeyDown: sheet.keydown, onCopy: sheet.copyCells, onPaste: sheet.pasteCells,
        onPointerMove: sheet.move, onPointerUp: sheet.end, onPointerCancel: sheet.cancelGesture,
      })}
    >
      <div className="og-scroll" data-og-scroll="" ref={ref} onScroll={onScroll} style={{ maxHeight: height }}>
        <div className="og-canvas" style={{ width: layout.total, minWidth: '100%' }}>
          <div className="og-sticky-top">
            <HeaderRows table={table} boxes={boxes} columns={columnsById}
              sorting={sorting ?? EMPTY} onSort={onSortChange} onWidth={changeWidth}
              reorder={headerReorder} />
            <PinnedRows rows={pinnedTop} side="top" loadIndex={headerCount + 1} height={rowHeight}
              boxes={boxes} columns={columnsById} getId={props.getRowId} />
          </div>
          <div className="og-body" role="rowgroup" style={{ height: range.height }}>
            {visible.rows.map((row, ordinal) => {
              const rowIndex = visible.start + ordinal;
              const offset = offsetAt(rowIndex);
              const top = range.top + offset - offsetAt(range.start);
              const height = offsetAt(rowIndex + 1) - offset;
              const node = nodes?.[rowIndex];
              if (node?.detail) return <div key={row.id} className="og-row og-detail-row" role="row"
                aria-rowindex={rowIndex + dataIndex} style={{ top, height }}>
                <div role="gridcell" aria-colspan={layout.boxes.length} style={{ left: viewport.left, width: viewport.width }}>
                  {props.renderDetail?.(row.value)}
                </div>
              </div>;
              return <div
                key={row.id} className="og-row" role="row" aria-rowindex={rowIndex + dataIndex}
                aria-level={props.getChildren && node ? node.depth + 1 : undefined}
                aria-expanded={node?.branch ? expanded.has(node.id) : undefined}
                data-og-row-index={rowIndex} style={{ top, height }}
                onDragOver={props.onRowMove ? event => event.preventDefault() : undefined}
                onDrop={props.onRowMove ? event => {
                  event.preventDefault();
                  const from = dragRow.current;
                  if (from && from.id !== row.id) props.onRowMove?.(from, { id: row.id, index: rowIndex });
                  dragRow.current = undefined;
                } : undefined}
              >
                {boxes.map(box => {
                  const overlay = overlays.get(rowIndex)?.get(box.index);
                  if (overlay && !overlay.active) return null;
                  const index = overlay?.row ?? rowIndex;
                  const rendered = overlay?.column ?? box;
                  const point = { row: index, column: rendered.index };
                  const column = columnsById.get(rendered.id);
                  const cellRow = overlay ? { id: gridData.getRowId(rows[index]!, index), value: rows[index]! } : row;
                  const selected = sheet.enabled && sheet.selected(point);
                  const editing = sheet.editing?.row.id === cellRow.id && sheet.editing.columnId === rendered.id;
                  return <div
                    key={box.id} className="og-cell" role="gridcell" aria-colindex={rendered.index + 1}
                    aria-rowspan={overlay?.rows} aria-colspan={overlay?.columns}
                    data-og-col-id={rendered.id} data-og-pinned={rendered.pin ?? undefined} data-og-align={column?.align}
                    style={overlay ? { left: overlay.left, width: overlay.width, top: offsetAt(index) - offset,
                      height: offsetAt(index + overlay.rows) - offsetAt(index), zIndex: 2 } : { left: box.start, width: box.width }}
                    {...(sheet.enabled && {
                      id: sheet.cellId(point), 'aria-selected': selected, 'data-og-selected': selected || undefined,
                      'data-og-editing': editing || undefined, 'data-og-fill': sheet.filled(point) || undefined,
                      onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => sheet.begin(event, point),
                      onDoubleClick: () => sheet.openEditor(point, cellRow),
                      onContextMenu: (event: React.MouseEvent<HTMLDivElement>) => sheet.context(event, point),
                    })}
                  >
                    {editing ? sheet.renderEditor()
                      : <>
                        {rendered.index === 0 && node && <span className="og-tree-indent" style={{ width: node.depth * 14 }} />}
                        {rendered.index === 0 && node?.branch && <button type="button" className="og-row-trigger"
                          aria-label={expanded.has(node.id) ? props.rowLabels?.collapse ?? 'Collapse row' : props.rowLabels?.expand ?? 'Expand row'}
                          aria-expanded={expanded.has(node.id)} onClick={() => toggle(node.id)}>{expanded.has(node.id) ? '▾' : '▸'}</button>}
                        {rendered.index === 0 && props.onRowMove && <button type="button" className="og-row-trigger" draggable
                          aria-label={props.rowLabels?.drag ?? 'Drag row'} onDragStart={event => {
                            dragRow.current = { id: row.id, index: rowIndex };
                            event.dataTransfer.effectAllowed = 'move';
                            event.dataTransfer.setData('text/plain', String(rowIndex));
                          }} onDragEnd={() => { dragRow.current = undefined; }}>⋮⋮</button>}
                        {column?.value?.(cellRow.value, index)}
                      </>}
                    {sheet.enabled && !editing && sheet.canFill(point) && <button type="button" className="og-fill-handle"
                      aria-label={sheet.labels.fill} tabIndex={-1} onPointerDown={event => sheet.begin(event, point, true)} />}
                  </div>;
                })}
              </div>;
            })}
          </div>
          <PinnedRows rows={pinnedBottom} side="bottom" loadIndex={dataIndex + length} height={rowHeight}
            boxes={boxes} columns={columnsById} getId={props.getRowId} />
        </div>
      </div>
    </div>
    {sheet.status}{sheet.menu}
  </>);
}
