import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import type { PointerEvent } from 'react';
import type { ColumnBox } from '../engine/geometry';
import { DEFAULT_MAX_WIDTH } from '../engine/column-width';
import { windowHeaders } from '../engine/header-window';
import type { HeaderIndex } from '../engine/header-window';
import type { SortColumn } from '../engine/protocol';
import { useHeaderReordering } from './header-reordering';
import type { HeaderReordering } from './header-reordering';
import type { GridColumn, HeaderMenuSeam } from './types';
import { OgHeaderMenuButton } from './header-menu-button';

export const HEADER_HEIGHT = 36;

interface HeaderProps<T> {
  headers: HeaderIndex<T>;
  boxes: readonly ColumnBox[];
  columns: ReadonlyMap<string, GridColumn<T>>;
  onWidth(id: string, width: number, finished: boolean): void;
  sorting: readonly SortColumn[];
  onSort?: ((sort: readonly SortColumn[], sourceId?: string, multiSort?: boolean) => void) | undefined;
  reorder?: HeaderReordering | undefined;
  headerMenu?: HeaderMenuSeam | undefined;
  headerRowEdit?: ((id: string) => {
    focusRef(node: HTMLElement | null): void;
    onKeyDown?(event: React.KeyboardEvent<HTMLElement>): void;
  } | undefined) | undefined;
}

function SizeHandle({ id, label, width, min, max, reverse, change, autoSize }: {
  id: string; label: string; width: number; min: number; max: number; reverse: boolean;
  change(id: string, value: number, finished: boolean): void;
  autoSize?: ((id: string) => void) | undefined;
}) {
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
  }, []);
  function resize(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    if (active.current) return;
    const target = event.currentTarget;
    const start = event.clientX;
    const pointerId = event.pointerId;
    try { target.setPointerCapture(pointerId); } catch { return; }
    const abort = new AbortController();
    active.current = abort;
    const options = { signal: abort.signal };
    let current = width;
    let closed = false;
    const move = (moveEvent: globalThis.PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      const delta = moveEvent.clientX - start;
      const next = Math.max(min, Math.min(max, width + (reverse ? -delta : delta)));
      if (next === current) return;
      current = next;
      change(id, current, false);
    };
    const finish = () => {
      if (closed) return;
      closed = true;
      active.current = null;
      change(id, current, true);
      abort.abort();
      if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
    };
    const end = (endEvent: globalThis.PointerEvent) => {
      if (endEvent.pointerId === pointerId) finish();
    };
    const escape = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key !== 'Escape') return;
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      finish();
    };
    target.addEventListener('pointermove', move, options);
    target.addEventListener('pointerup', end, options);
    target.addEventListener('lostpointercapture', end, { ...options, once: true });
    target.ownerDocument.addEventListener('keydown', escape, options);
  }
  return <button
    className="og-resizer" type="button" role="separator" tabIndex={-1} aria-orientation="vertical"
    aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={width}
    onPointerDown={resize}
    onDoubleClick={() => autoSize?.(id)}
    onKeyDown={event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const delta = event.key === 'ArrowRight' ? 8 : -8;
      change(id, Math.max(min, Math.min(max, width + delta)), true);
    }}
  />;
}

function GridHeaderRows<T>({ headers, boxes, columns, sorting, onSort, onWidth, reorder, headerMenu, headerRowEdit }: HeaderProps<T>) {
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
      // Bottom-anchored keys preserve leaf headers when group depth changes.
      <div className="og-header-row" role="row" aria-rowindex={row + 1} key={rows.length - row} style={{ height: HEADER_HEIGHT }}>
        {window.map(({ header, columnId, columnIndex, first, last }) => {
          const definition = columns.get(columnId);
          if (!definition) return null;
          const leaf = !header.isPlaceholder && !header.subHeaders.length;
          const sort = sorting.find(item => item.id === definition.id);
          const sortable = leaf && definition.sortable && onSort;
          const movable = !header.isPlaceholder && reorder?.model.canMove(definition.id);
          const target = move.drag?.placement;
          const scope = target?.target === definition.id && reorder?.model.bounds(definition.id);
          const atEdge = scope && (target?.side === 'before' ? first.id === scope.first : last.id === scope.last);
          const headerWidth = last.start + last.width - first.start;
          const compact = headerWidth <= 65;
          const sortGap = movable ? Math.max(0, Math.min(12, headerWidth - 62)) : undefined;
          const headerEdit = !header.isPlaceholder ? headerRowEdit?.(definition.id) : undefined;
          const menuState = leaf ? headerMenu?.buttonState?.(definition.id) : undefined;
          const submitSort = (multi: boolean) => {
            if (!sortable) return;
            const rest = multi ? sorting.filter(item => item.id !== definition.id) : [];
            onSort(sort?.desc ? rest : [...rest, { id: definition.id, desc: sort !== undefined }], definition.id, multi);
          };
          return <div
            key={header.id} role={header.isPlaceholder ? 'presentation' : 'columnheader'}
            tabIndex={header.isPlaceholder ? undefined : headerRowEdit ? definition.id === headers.roots[0]?.columnId ? 0 : -1 : -1}
            aria-label={header.isPlaceholder ? undefined : definition.headerAriaLabel}
            aria-colindex={columnIndex + 1} aria-colspan={header.colSpan > 1 ? header.colSpan : undefined}
            aria-sort={sortable ? (sort ? sort.desc ? 'descending' : 'ascending' : 'none') : undefined}
            data-og-col-id={definition.id} data-og-pinned={first.pin ?? undefined} data-og-align={definition.align}
            data-og-movable={movable || undefined}
            data-og-compact-header={compact || undefined}
            data-og-tiny-header={headerWidth < 44 || undefined}
            data-og-col-dragging={movable && move.drag?.id === definition.id ? true : undefined}
            data-og-col-drop={!header.isPlaceholder && atEdge ? target?.side : undefined}
            ref={headerEdit?.focusRef}
            onKeyDown={event => {
              headerEdit?.onKeyDown?.(event);
              if (event.defaultPrevented || event.target !== event.currentTarget) return;
              if (event.altKey && event.key === 'ArrowDown' && leaf && menuState && !menuState.suppressed) {
                event.preventDefault();
                const anchor = event.currentTarget.querySelector<HTMLElement>('.og-header-menu-button');
                if (anchor) headerMenu?.onOpen?.(definition.id, anchor, event.currentTarget);
                return;
              }
              if (event.key === 'Enter' && sortable) {
                event.preventDefault();
                submitSort(event.shiftKey);
                return;
              }
              if (!event.altKey
                || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')
                || !leaf || definition.resizable === false || !header.column.getCanResize()) return;
              event.preventDefault();
              const delta = event.key === 'ArrowRight' ? 2 : -2;
              const next = first.width + (first.pin === 'right' ? -delta : delta);
              onWidth(
                definition.id,
                Math.max(definition.minWidth ?? 36, Math.min(definition.maxWidth ?? DEFAULT_MAX_WIDTH, next)),
                true,
              );
            }}
            {...(leaf && headerMenu?.onContextMenu ? {
              onContextMenu: (event: React.MouseEvent<HTMLDivElement>) =>
                headerMenu.onContextMenu?.(definition.id, event, event.currentTarget),
            } : {})}
            className={['og-cell', 'og-header-cell', definition.headerClass].filter(Boolean).join(' ')}
            style={{ left: first.start, width: headerWidth }}
          >
            {movable && <button type="button" tabIndex={-1} className="og-column-grip" data-og-move-column={definition.id}
              aria-label={move.label(definition.id)} aria-pressed={move.picked === definition.id}
              aria-keyshortcuts="ArrowLeft ArrowRight"
              data-og-col-pick-target={move.picked !== undefined && reorder?.model.placement(move.picked, definition.id) ? true : undefined}
              title={move.label(definition.id)}
              onPointerDown={event => move.begin(definition.id, event)}
              onClick={() => move.pick(definition.id)} onKeyDown={event => move.keydown(definition.id, event)}
            />}
            {!header.isPlaceholder && (sortable
              ? <span className="og-sort" style={sortGap === undefined ? undefined : { marginInlineEnd: sortGap }}
                onClick={event => submitSort(event.shiftKey)}
              >{definition.header}<span aria-hidden="true">{sort ? sort.desc ? ' ↓' : ' ↑' : ''}</span></span>
              : <span className="og-header-label" style={sortGap === undefined ? undefined : { marginInlineEnd: sortGap }}>{definition.header}</span>)}
            {!header.isPlaceholder && definition.headerActions}
            {leaf && menuState && <OgHeaderMenuButton
              alwaysVisible={menuState.alwaysVisible}
              suppressed={menuState.suppressed}
              open={menuState.open}
              onOpen={(anchor) => {
                if (move.isDragging()) return;
                const cell = anchor.closest('[role="columnheader"]') as HTMLElement | null;
                headerMenu?.onOpen?.(definition.id, anchor, cell ?? anchor);
              }}
              onPointerDown={compact && movable ? event => move.begin(definition.id, event) : undefined}
            />}
            {leaf && definition.resizable !== false && header.column.getCanResize() && <SizeHandle
              id={definition.id}
              label={`Resize ${typeof definition.header === 'string' && definition.header
                ? definition.header
                : definition.headerAriaLabel ?? definition.id}`}
              width={first.width} min={definition.minWidth ?? 36} max={definition.maxWidth ?? DEFAULT_MAX_WIDTH}
              reverse={first.pin === 'right'} change={onWidth} autoSize={headerMenu?.autoSize}
            />}
          </div>;
        })}
      </div>
    ))}
  </div>{reorder && <span className="og-column-announcement" role="status">{move.announcement}</span>}</>;
}

export const HeaderRows = React.memo(GridHeaderRows) as typeof GridHeaderRows;
