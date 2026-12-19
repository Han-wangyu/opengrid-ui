import React, { useCallback, useMemo } from 'react';
import type { PointerEvent } from 'react';
import type { ColumnBox } from '../engine/geometry';
import { windowHeaders } from '../engine/header-window';
import type { HeaderIndex } from '../engine/header-window';
import type { SortColumn } from '../engine/protocol';
import { useHeaderReordering } from './header-reordering';
import type { HeaderReordering } from './header-reordering';
import type { GridColumn } from './types';

export const HEADER_HEIGHT = 36;

interface HeaderProps<T> {
  headers: HeaderIndex<T>;
  boxes: readonly ColumnBox[];
  columns: ReadonlyMap<string, GridColumn<T>>;
  onWidth(id: string, width: number): void;
  sorting: readonly SortColumn[];
  onSort?: ((sort: readonly SortColumn[]) => void) | undefined;
  reorder?: HeaderReordering | undefined;
  headerRowEdit?: ((id: string) => {
    focusRef(node: HTMLElement | null): void;
    onKeyDown?(event: React.KeyboardEvent<HTMLElement>): void;
  } | undefined) | undefined;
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
    className="og-resizer" type="button" role="separator" tabIndex={-1} aria-orientation="vertical"
    aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={width}
    onPointerDown={resize}
    onKeyDown={event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      change(id, Math.max(min, Math.min(max, width + (event.key === 'ArrowRight' ? 8 : -8))));
    }}
  />;
}

function GridHeaderRows<T>({ headers, boxes, columns, sorting, onSort, onWidth, reorder, headerRowEdit }: HeaderProps<T>) {
  const rows = useMemo(() => windowHeaders(headers, boxes), [headers, boxes]);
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
    {rows.map((window, row) => (
      <div className="og-header-row" role="row" aria-rowindex={row + 1} key={row} style={{ height: HEADER_HEIGHT }}>
        {window.map(({ header, columnIndex, first, last }) => {
          const definition = columns.get(header.column.id);
          if (!definition) return null;
          const leaf = !header.isPlaceholder && !header.subHeaders.length;
          const sort = sorting.find(item => item.id === definition.id);
          const sortable = leaf && definition.sortable && onSort;
          const movable = !header.isPlaceholder && reorder?.model.canMove(definition.id);
          const target = move.drag?.placement;
          const scope = target?.target === definition.id && reorder?.model.bounds(definition.id);
          const atEdge = scope && (target?.side === 'before' ? first.id === scope.first : last.id === scope.last);
          const headerEdit = !header.isPlaceholder ? headerRowEdit?.(definition.id) : undefined;
          return <div
            key={header.id} role={header.isPlaceholder ? 'presentation' : 'columnheader'}
            tabIndex={header.isPlaceholder ? undefined : -1}
            aria-label={header.isPlaceholder ? undefined : definition.headerAriaLabel}
            aria-colindex={columnIndex + 1} aria-colspan={header.colSpan > 1 ? header.colSpan : undefined}
            aria-sort={sortable ? (sort ? sort.desc ? 'descending' : 'ascending' : 'none') : undefined}
            data-og-col-id={definition.id} data-og-pinned={first.pin ?? undefined} data-og-align={definition.align}
            data-og-movable={movable || undefined}
            data-og-col-dragging={movable && move.drag?.id === definition.id ? true : undefined}
            data-og-col-drop={movable && atEdge ? target?.side : undefined}
            ref={headerEdit?.focusRef}
            onKeyDown={headerEdit?.onKeyDown}
            className={['og-cell', 'og-header-cell', definition.headerClass].filter(Boolean).join(' ')}
            style={{ left: first.start, width: last.start + last.width - first.start }}
          >
            {movable && <button type="button" tabIndex={-1} className="og-column-grip" data-og-move-column={definition.id}
              aria-label={move.label(definition.id)} aria-pressed={move.picked === definition.id}
              aria-keyshortcuts="ArrowLeft ArrowRight"
              data-og-col-pick-target={move.picked && reorder?.model.placement(move.picked, definition.id) ? true : undefined}
              title={move.label(definition.id)}
              onPointerDown={event => move.begin(definition.id, event)}
              onClick={() => move.pick(definition.id)} onKeyDown={event => move.keydown(definition.id, event)}
            />}
            {!header.isPlaceholder && (sortable
              ? <button type="button" tabIndex={-1} className="og-sort" onClick={event => {
                const rest = event.shiftKey ? sorting.filter(item => item.id !== definition.id) : [];
                onSort(sort?.desc ? rest : [...rest, { id: definition.id, desc: sort !== undefined }]);
              }}>{definition.header}<span aria-hidden="true">{sort ? sort.desc ? ' ↓' : ' ↑' : ''}</span></button>
              : definition.header)}
            {!header.isPlaceholder && definition.headerActions}
            {leaf && header.column.getCanResize() && <SizeHandle
              id={definition.id}
              label={`Resize ${typeof definition.header === 'string' && definition.header
                ? definition.header
                : definition.headerAriaLabel ?? definition.id}`}
              width={first.width} min={definition.minWidth ?? 48} max={definition.maxWidth ?? 960}
              change={onWidth}
            />}
          </div>;
        })}
      </div>
    ))}
  </div>{reorder && <span className="og-column-announcement" role="status">{move.announcement}</span>}</>;
}

export const HeaderRows = React.memo(GridHeaderRows) as typeof GridHeaderRows;
