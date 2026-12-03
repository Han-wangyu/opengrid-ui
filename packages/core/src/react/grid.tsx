import React, { useCallback, useImperativeHandle, useMemo, useState } from 'react';
import { columnWindow, physicalRowOffset, rowWindow } from '../engine/geometry';
import { useColumns } from './columns';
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

  useImperativeHandle(props.handle, () => ({
    table,
    scrollToRow(index) {
      element?.scrollTo({ top: physicalRowOffset(index, length, rowHeight, availableHeight) });
    },
  }), [table, element, length, rowHeight, availableHeight]);

  return (
    <div
      className={['og-grid', props.className].filter(Boolean).join(' ')}
      role="grid" aria-label={label} aria-rowcount={length + headerCount}
      aria-colcount={layout.boxes.length} style={props.style}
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
                {boxes.map(box => (
                  <div
                    key={box.id} className="og-cell" role="gridcell" aria-colindex={box.index + 1}
                    data-og-col-id={box.id} data-og-pinned={box.pin ?? undefined} data-og-align={columnsById.get(box.id)?.align}
                    style={{ left: box.start, width: box.width }}
                  >
                    {columnsById.get(box.id)?.value?.(row.value, rowIndex)}
                  </div>
                ))}
              </div>;
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
