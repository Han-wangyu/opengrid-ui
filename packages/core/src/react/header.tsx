import React, { useCallback } from 'react';
import type { Header, Table } from '@tanstack/table-core';
import type { PointerEvent } from 'react';
import type { ColumnBox } from '../engine/geometry';
import type { SortColumn } from '../engine/protocol';
import { useHeaderReordering } from './header-reordering';
import type { HeaderReordering } from './header-reordering';
import type { GridColumn } from './types';

export const HEADER_HEIGHT = 36;

interface HeaderProps<T> {
  table: Table<T>;
  boxes: readonly ColumnBox[];
  columns: ReadonlyMap<string, GridColumn<T>>;
  onWidth(id: string, width: number): void;
  sorting: readonly SortColumn[];
  onSort?: ((sort: readonly SortColumn[]) => void) | undefined;
  reorder?: HeaderReordering | undefined;
}

function SizeHandle({ id, label, width, min, max, change }: {
  id: string; label: string; width: number; min: number; max: number; change(id: string, value: number): void;
}) {
  function resize(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    const target = event.currentTarget;
    const start = event.clientX;
    const abort = new AbortController();
    const options = { signal: abort.signal };
    target.setPointerCapture(event.pointerId);
    const move = (moveEvent: globalThis.PointerEvent) => {
      change(id, Math.max(min, Math.min(max, width + moveEvent.clientX - start)));
    };
    target.addEventListener('pointermove', move, options);
    target.addEventListener('lostpointercapture', () => abort.abort(), { ...options, once: true });
  }
  return <button
    className="og-resizer" type="button" role="separator" aria-orientation="vertical"
    aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={width}
    onPointerDown={resize}
    onKeyDown={event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      change(id, Math.max(min, Math.min(max, width + (event.key === 'ArrowRight' ? 8 : -8))));
    }}
  />;
}

function leafBoxes<T>(header: Header<T, unknown>, boxes: ReadonlyMap<string, ColumnBox>): ColumnBox[] {
  if (header.subHeaders.length) return header.subHeaders.flatMap(child => leafBoxes(child, boxes));
  const box = boxes.get(header.column.id);
  return box ? [box] : [];
}

export function HeaderRows<T>({ table, boxes, columns, sorting, onSort, onWidth, reorder }: HeaderProps<T>) {
  const groups = [table.getLeftHeaderGroups(), table.getCenterHeaderGroups(), table.getRightHeaderGroups()];
  const visible = new Map(boxes.map(box => [box.id, box]));
  const headerName = useCallback((id: string) => {
    const label = columns.get(id)?.header;
    return typeof label === 'string' ? label : id;
  }, [columns]);
  const move = useHeaderReordering(reorder, boxes, headerName);
  return <><div className="og-header" role="rowgroup" ref={move.root}
    {...(reorder && {
      onPointerMove: move.move, onLostPointerCapture: move.lost,
      onPointerUp: (event: PointerEvent<HTMLDivElement>) => move.end(event, true),
      onPointerCancel: (event: PointerEvent<HTMLDivElement>) => move.end(event, false),
    })}
  >
    {Array.from({ length: table.getHeaderGroups().length }, (_, row) => (
      <div className="og-header-row" role="row" aria-rowindex={row + 1} key={row} style={{ height: HEADER_HEIGHT }}>
        {groups.flatMap(group => group[row]?.headers.map(header => {
          const children = leafBoxes(header, visible);
          const first = children[0];
          const last = children[children.length - 1];
          const definition = columns.get(header.column.id);
          if (!first || !last || !definition) return null;
          const leaf = !header.isPlaceholder && !header.subHeaders.length;
          const sort = sorting.find(item => item.id === definition.id);
          const sortable = leaf && definition.sortable && onSort;
          const movable = !header.isPlaceholder && reorder?.model.canMove(definition.id);
          const target = move.drag?.placement;
          const scope = target?.target === definition.id && reorder?.model.bounds(definition.id);
          const atEdge = scope && (target?.side === 'before' ? first.id === scope.first : last.id === scope.last);
          return <div
            key={header.id} role={header.isPlaceholder ? 'presentation' : 'columnheader'}
            aria-colindex={first.index + 1} aria-colspan={header.colSpan > 1 ? header.colSpan : undefined}
            aria-sort={sortable ? (sort ? sort.desc ? 'descending' : 'ascending' : 'none') : undefined}
            data-og-col-id={definition.id} data-og-pinned={first.pin ?? undefined} data-og-align={definition.align}
            data-og-movable={movable || undefined}
            data-og-col-dragging={movable && move.drag?.id === definition.id ? true : undefined}
            data-og-col-drop={movable && atEdge ? target?.side : undefined}
            className="og-cell og-header-cell" style={{ left: first.start, width: last.start + last.width - first.start }}
          >
            {movable && <button type="button" className="og-column-grip" data-og-move-column={definition.id}
              aria-label={move.label(definition.id)} aria-pressed={move.picked === definition.id}
              aria-keyshortcuts="ArrowLeft ArrowRight"
              data-og-col-pick-target={move.picked && reorder?.model.placement(move.picked, definition.id) ? true : undefined}
              title={move.label(definition.id)}
              onPointerDown={event => move.begin(definition.id, event)}
              onClick={() => move.pick(definition.id)} onKeyDown={event => move.keydown(definition.id, event)}
            />}
            {!header.isPlaceholder && (sortable
              ? <button type="button" className="og-sort" onClick={event => {
                const rest = event.shiftKey ? sorting.filter(item => item.id !== definition.id) : [];
                onSort(sort?.desc ? rest : [...rest, { id: definition.id, desc: sort !== undefined }]);
              }}>{definition.header}<span aria-hidden="true">{sort ? sort.desc ? ' ↓' : ' ↑' : ''}</span></button>
              : definition.header)}
            {!header.isPlaceholder && definition.headerActions}
            {leaf && header.column.getCanResize() && <SizeHandle
              id={definition.id}
              label={`Resize ${typeof definition.header === 'string' ? definition.header : definition.id}`}
              width={first.width} min={definition.minWidth ?? 48} max={definition.maxWidth ?? 960}
              change={onWidth}
            />}
          </div>;
        }) ?? [])}
      </div>
    ))}
  </div>{reorder && <span className="og-column-announcement" role="status">{move.announcement}</span>}</>;
}
