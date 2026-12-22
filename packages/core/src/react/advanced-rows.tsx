import React, { useMemo, useRef, useState } from 'react';
import type { Key } from 'react';
import type { ColumnBox } from '../engine/geometry';
import { offsetsFor } from '../engine/row-layout';
import { sheetRowOrder } from '../engine/sheet-rows';
import type { SheetRowOrder } from '../engine/sheet-rows';
import type { GridColumn, GridProps, GridRowTree, PinnedRowsBatch, PinnedRowsRowEdit } from './types';
import { basicFocus } from './basic-keyboard';

interface GridNode<T> {
  id: Key;
  value: T;
  depth: number;
  branch: boolean;
  detail: boolean;
}

interface RowModel<T> {
  rows: readonly T[];
  nodes: GridNode<T>[] | undefined;
  offsets: Float64Array | undefined;
  sheetRows: SheetRowOrder | undefined;
  active: ReadonlySet<Key>;
  toggle(id: Key): void;
}

const empty: readonly never[] = [];

export function useRowModel<T>(props: GridProps<T>, fallback: number): RowModel<T> {
  const local = props.rows ?? empty;
  const [defaultExpanded, setExpanded] = useState<readonly Key[]>(props.defaultExpanded ?? empty);
  const expanded = props.expanded ?? defaultExpanded;
  const active = useMemo(() => new Set(expanded), [expanded]);
  const flattened = useMemo(() => {
    if (props.source || (!props.getChildren && !props.renderDetail)) return undefined;
    const nodes: GridNode<T>[] = [];
    const details: number[] = [];
    function visit(row: T, index: number, depth: number) {
      const id = props.getRowId(row, index);
      const children = props.getChildren?.(row) ?? [];
      nodes.push({ id, value: row, depth, branch: !!children.length || !!props.renderDetail, detail: false });
      if (!active.has(id)) return;
      if (props.renderDetail) {
        details.push(nodes.length);
        nodes.push({ id: '_detail-' + String(id), value: row, depth, branch: false, detail: true });
      }
      children.forEach((child, offset) => visit(child, offset, depth + 1));
    }
    local.forEach((row, index) => visit(row, index, 0));
    return { nodes, sheetRows: sheetRowOrder(nodes.length, details) };
  }, [local, props.source, props.getChildren, props.renderDetail, props.getRowId, active]);

  const nodes = flattened?.nodes;
  const rows = useMemo(() => nodes?.map(node => node.value) ?? local, [nodes, local]);
  const offsets = useMemo(() => {
    if (props.source || !props.getRowHeight && !props.renderDetail) return undefined;
    return offsetsFor(rows.map((row, index) => nodes?.[index]?.detail
      ? props.detailHeight ?? 144 : props.getRowHeight?.(row, index) ?? fallback));
  }, [rows, nodes, props.source, props.getRowHeight, props.detailHeight, props.renderDetail, fallback]);

  function toggle(id: Key) {
    const next = active.has(id) ? expanded.filter(item => item !== id) : [...expanded, id];
    if (props.expanded === undefined) setExpanded(next);
    props.onExpandedChange?.(next);
  }
  return { rows, nodes, offsets, sheetRows: flattened?.sheetRows, active, toggle };
}

export function TreeControls({ tree: { depth, branch }, labels }: {
  tree: GridRowTree; labels: GridProps<unknown>['rowLabels'];
}) {
  const toggle = useRef<HTMLButtonElement>(null);
  return <>
    <span className="og-tree-indent" style={{ width: depth * 14 }} />
    {branch && <button ref={toggle} type="button" tabIndex={-1} className="og-row-trigger"
      aria-label={branch.expanded ? labels?.collapse ?? 'Collapse row' : labels?.expand ?? 'Expand row'}
      aria-expanded={branch.expanded} onClick={branch.toggle}>{branch.pending ? '…' : branch.expanded ? '▾' : '▸'}</button>}
    {branch?.retry && <button type="button" tabIndex={-1} className="og-row-trigger" aria-label={labels?.retry ?? 'Retry loading row'}
      onClick={() => { toggle.current?.focus({ preventScroll: true }); branch.retry?.(); }}>↻</button>}
  </>;
}

export function PinnedRows<T>({ rows, side, loadIndex, height, boxes, columns, getId, batch, rowEdit, basic }: {
  rows: readonly T[]; side: 'top' | 'bottom'; loadIndex: number; height: number;
  boxes: readonly ColumnBox[]; columns: ReadonlyMap<string, GridColumn<T>>;
  getId(row: T, index: number): Key;
  batch?: PinnedRowsBatch<T> | undefined;
  rowEdit?: PinnedRowsRowEdit<T> | undefined;
  basic?: boolean | undefined;
}) {
  if (!rows.length) return null;
  return <div className={`og-rows-pinned og-rows-${side}`} role="rowgroup">
    {rows.map((row, index) => {
      const id = getId(row, index);
      return <div key={id} className="og-row-pinned" data-og-pinned-row={side}
        role="row" aria-rowindex={loadIndex + index} data-og-pinned-row-index={index} style={{ height }}>
        {boxes.map(box => {
          const column = columns.get(box.id);
          const pending = batch?.pendingOf(id, box.id, side);
          const editing = batch?.editing?.rowId === id
            && batch.editing.columnId === box.id && batch.editing.rowPinned === side;
          const cellRef = { row, rowId: id, rowIndex: index, rowPinned: side, columnId: box.id };
          const rowHandlers = rowEdit?.cellHandlers(cellRef);
          const rowEditor = rowEdit?.renderCellEditor(cellRef);
          return <div key={box.id}
            ref={rowHandlers?.focusRef}
            className={['og-cell', column?.cellClass, pending !== undefined && 'og-cell-batch-edit'].filter(Boolean).join(' ')}
            role={column?.cellRole ?? 'gridcell'} aria-colindex={box.index + 1}
            data-og-col-id={box.id} data-og-pinned={box.pin ?? undefined}
            data-og-batch-edit={pending !== undefined ? '' : undefined}
            data-og-row-editing={rowEdit?.isRowEditing(id, side) && rowEditor ? '' : undefined}
            data-og-align={column?.align} style={{ left: box.start, width: box.width }}
            {...(batch && !rowEdit && {
              onDoubleClick: () => {
                batch.openEditor({ row, rowId: id, rowIndex: index, rowPinned: side, columnId: box.id });
              },
            })}
            {...(basic && !rowHandlers && {
              tabIndex: -1,
              onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
                if (editing) return;
                basicFocus(event.currentTarget);
                event.currentTarget.focus({ preventScroll: true });
              },
            })}
            {...(rowHandlers && {
              onPointerDown: rowHandlers.onPointerDown, onDoubleClick: rowHandlers.onDoubleClick,
              ...(rowHandlers.tabIndex !== undefined && { tabIndex: rowHandlers.tabIndex }),
              ...(rowHandlers.onKeyDown && { onKeyDown: rowHandlers.onKeyDown }),
            })}
          >
            {rowEditor ? rowEditor
              : editing ? batch?.renderEditor()
                : pending !== undefined ? pending : column?.value?.(row, index, id)}
          </div>;
        })}
      </div>;
    })}
  </div>;
}
