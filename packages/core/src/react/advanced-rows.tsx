import React, { useMemo, useRef, useState } from 'react';
import type { Key } from 'react';
import type { ColumnBox } from '../engine/geometry';
import { offsetsFor } from '../engine/row-layout';
import type { GridColumn, GridProps, GridRowTree } from './types';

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
  active: ReadonlySet<Key>;
  toggle(id: Key): void;
}

const empty: readonly never[] = [];

export function useRowModel<T>(props: GridProps<T>, fallback: number): RowModel<T> {
  const local = props.rows ?? empty;
  const [defaultExpanded, setExpanded] = useState<readonly Key[]>(props.defaultExpanded ?? empty);
  const expanded = props.expanded ?? defaultExpanded;
  const active = useMemo(() => new Set(expanded), [expanded]);
  const nodes = useMemo(() => {
    if (props.source || (!props.getChildren && !props.renderDetail)) return undefined;
    const result: GridNode<T>[] = [];
    function visit(row: T, index: number, depth: number) {
      const id = props.getRowId(row, index);
      const children = props.getChildren?.(row) ?? [];
      result.push({ id, value: row, depth, branch: !!children.length || !!props.renderDetail, detail: false });
      if (!active.has(id)) return;
      if (props.renderDetail) result.push({ id: '_detail-' + String(id), value: row, depth, branch: false, detail: true });
      children.forEach((child, offset) => visit(child, offset, depth + 1));
    }
    local.forEach((row, index) => visit(row, index, 0));
    return result;
  }, [local, props.source, props.getChildren, props.renderDetail, props.getRowId, active]);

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
  return { rows, nodes, offsets, active, toggle };
}

export function TreeControls({ tree: { depth, branch }, labels }: {
  tree: GridRowTree; labels: GridProps<unknown>['rowLabels'];
}) {
  const toggle = useRef<HTMLButtonElement>(null);
  return <>
    <span className="og-tree-indent" style={{ width: depth * 14 }} />
    {branch && <button ref={toggle} type="button" className="og-row-trigger"
      aria-label={branch.expanded ? labels?.collapse ?? 'Collapse row' : labels?.expand ?? 'Expand row'}
      aria-expanded={branch.expanded} onClick={branch.toggle}>{branch.pending ? '…' : branch.expanded ? '▾' : '▸'}</button>}
    {branch?.retry && <button type="button" className="og-row-trigger" aria-label={labels?.retry ?? 'Retry loading row'}
      onClick={() => { toggle.current?.focus({ preventScroll: true }); branch.retry?.(); }}>↻</button>}
  </>;
}

export function PinnedRows<T>({ rows, side, loadIndex, height, boxes, columns, getId }: {
  rows: readonly T[]; side: 'top' | 'bottom'; loadIndex: number; height: number;
  boxes: readonly ColumnBox[]; columns: ReadonlyMap<string, GridColumn<T>>;
  getId(row: T, index: number): Key;
}) {
  if (!rows.length) return null;
  return <div className={`og-rows-pinned og-rows-${side}`} role="rowgroup">
    {rows.map((row, index) => <div key={getId(row, index)} className="og-row-pinned" data-og-pinned-row={side}
      role="row" aria-rowindex={loadIndex + index} style={{ height }}>
      {boxes.map(box => <div key={box.id} className="og-cell" role="gridcell" aria-colindex={box.index + 1}
        data-og-col-id={box.id} data-og-pinned={box.pin ?? undefined}
        data-og-align={columns.get(box.id)?.align} style={{ left: box.start, width: box.width }}>
        {columns.get(box.id)?.value?.(row, index)}
      </div>)}
    </div>)}
  </div>;
}
