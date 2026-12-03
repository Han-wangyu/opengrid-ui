import React, { useCallback, useImperativeHandle, useMemo, useState } from 'react';
import { columnWindow, physicalRowOffset, rowWindow } from '../engine/geometry';
import { useColumns } from './columns';
import { CellEditor } from './cell-editor';
import { useSpreadsheet } from './spreadsheet';
import { HeaderRows, HEADER_HEIGHT } from './header';
import { useRows } from './row-data';
import { useViewport } from './viewport';
import type { GridProps } from './types';

const NO_SORT = [] as const;

export function Grid<T>(props: GridProps<T>) {
  const { columns, label, height = 400, rowHeight = 36, sorting, onSortChange, source, rows } = props;
  const [localWidths, setLocalWidths] = useState<Record<string, number>>({});
  const widths = props.columnWidths ?? localWidths;
  const { table, layout, columnsById } = useColumns(columns, widths);
  const changeWidth = useCallback((id: string, width: number) => {
    const next = { ...widths, [id]: width };
    if (props.columnWidths === undefined) setLocalWidths(next);
    props.onColumnWidthsChange?.(next);
  }, [widths, props.columnWidths, props.onColumnWidthsChange]);

  const { element, ref, viewport, onScroll } = useViewport(height);
  const headerCount = table.getHeaderGroups().length;
  const availableHeight = Math.max(1, viewport.height - headerCount * HEADER_HEIGHT);
  const length = source?.length ?? rows?.length ?? 0;
  const range = rowWindow(length, rowHeight, availableHeight, viewport.top, 3);
  const boxes = useMemo(
    () => columnWindow(layout, viewport.left, viewport.width, 40),
    [layout, viewport.left, viewport.width],
  );
  const visible = useRows(props, range, boxes.map(box => box.id));

  const sheet = useSpreadsheet(props, {
    rows: length, columns: layout.boxes.map(box => box.id),
    page: Math.max(1, Math.floor(availableHeight / rowHeight)),
    rowAt: index => visible.rows[index - visible.start],
    ensure(point) {
      const vertical = rowWindow(length, rowHeight, availableHeight, viewport.top, 0);
      if (point.row < vertical.start || point.row >= vertical.end) {
        element?.scrollTo({ top: physicalRowOffset(point.row, length, rowHeight, availableHeight) });
      }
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
    scrollToRow(index) {
      element?.scrollTo({ top: physicalRowOffset(index, length, rowHeight, availableHeight) });
    },
  }), [table, element, length, rowHeight, availableHeight]);

  return (<>
    <div
      className={['og-grid', props.className].filter(Boolean).join(' ')}
      role="grid" aria-label={label} aria-rowcount={length + headerCount}
      aria-colcount={layout.boxes.length} style={props.style}
      {...(sheet.enabled && {
        tabIndex: 0, 'aria-activedescendant': activeId, 'aria-multiselectable': true,
        onKeyDown: sheet.keydown, onCopy: sheet.copyCells, onPaste: sheet.pasteCells,
        onPointerMove: sheet.move, onPointerUp: sheet.end, onPointerCancel: sheet.cancelGesture,
      })}
    >
      <div className="og-scroll" data-og-scroll="" ref={ref} onScroll={onScroll} style={{ maxHeight: height }}>
        <div className="og-canvas" style={{ width: layout.total, minWidth: '100%' }}>
          <HeaderRows
            table={table} boxes={boxes} columns={columnsById}
            sorting={sorting ?? NO_SORT} onSort={onSortChange} onWidth={changeWidth}
          />
          <div className="og-body" role="rowgroup" style={{ height: range.height }}>
            {visible.rows.map((row, index) => {
              const rowIndex = visible.start + index;
              const top = range.top + (rowIndex - range.start) * rowHeight;
              return <div
                key={row.id} className="og-row" role="row" aria-rowindex={rowIndex + headerCount + 1}
                data-og-row-index={rowIndex} style={{ top, height: rowHeight }}
              >
                {boxes.map(box => {
                  const point = { row: rowIndex, column: box.index };
                  const column = columnsById.get(box.id);
                  const selected = sheet.enabled && sheet.selected(point);
                  const editing = sheet.editing?.point.row === rowIndex && sheet.editing.point.column === box.index;
                  return <div
                    key={box.id} className="og-cell" role="gridcell" aria-colindex={box.index + 1}
                    data-og-col-id={box.id} data-og-pinned={box.pin ?? undefined} data-og-align={column?.align}
                    style={{ left: box.start, width: box.width }}
                    {...(sheet.enabled && {
                      id: sheet.cellId(point), 'aria-selected': selected, 'data-og-selected': selected || undefined,
                      'data-og-editing': editing || undefined, 'data-og-fill': sheet.filled(point) || undefined,
                      onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => sheet.begin(event, point),
                      onDoubleClick: () => sheet.openEditor(point, row),
                      onContextMenu: (event: React.MouseEvent<HTMLDivElement>) => sheet.context(event, point),
                    })}
                  >
                    {editing && sheet.editing ? <CellEditor key={sheet.cellId(point)} label={sheet.labels.editor}
                      value={sheet.editing.text} save={sheet.saveEdit} cancel={sheet.cancelEdit} />
                      : column?.value?.(row.value, rowIndex)}
                    {sheet.enabled && !editing && sheet.canFill(point) && <button type="button" className="og-fill-handle"
                      aria-label={sheet.labels.fill} tabIndex={-1} onPointerDown={event => sheet.begin(event, point, true)} />}
                  </div>;
                })}
              </div>;
            })}
          </div>
        </div>
      </div>
    </div>
    {sheet.status}{sheet.menu}
  </>);
}
