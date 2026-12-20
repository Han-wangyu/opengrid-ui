import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  allGroupIds,
  buildOgChooserRows,
  toggleExpansion,
  triState,
} from '../engine/column-chooser';
import type { OgChooserRequest } from './popup-controller';
import { ensurePopupStyles } from './popup-style';
import { routeChooserTab, useChooserRowFocus } from './chooser-keyboard';
import { useFixedViewportPosition } from './viewport-position';

export interface OgChooserLabels {
  chooseColumns: string;
  searchColumns: string;
  searchPlaceholder: string;
  selectAll: string;
  expandAll: string;
  collapseAll: string;
  noMatches: string;
  visibleHint: string;
  hiddenHint: string;
  close: string;
  clear: string;
  columnSuffix: string;
  groupSuffix: string;
}

export const OG_DEFAULT_CHOOSER_LABELS: OgChooserLabels = {
  chooseColumns: 'Choose Columns',
  searchColumns: 'Search columns',
  searchPlaceholder: 'Search...',
  selectAll: 'Toggle All Columns Visibility',
  expandAll: 'Expand All Column Groups',
  collapseAll: 'Collapse All Column Groups',
  noMatches: 'No matches',
  visibleHint: 'Press SPACE to toggle visibility (visible)',
  hiddenHint: 'Press SPACE to toggle visibility (hidden)',
  close: 'Close',
  clear: 'Clear',
  columnSuffix: ' Column',
  groupSuffix: ' Column Group',
};

export interface OgColumnChooserProps {
  request: OgChooserRequest;
  parent: HTMLElement;
  // Centering container; defaults to the portal parent. The host centers in
  // the grid root even when popups portal to body.
  positionParent?: HTMLElement | undefined;
  close(): void;
  labels?: Partial<OgChooserLabels>;
}

const DIALOG_SIZE = 300;

interface OgDialogPlacement {
  top: number;
  left: number;
}

// Host dialog placement: centered in the container's *client* area (inside
// borders), clamped to the top-left when the container is smaller than the
// dialog. Coordinates are viewport-relative because the popup layer is a
// fixed zero-origin container.
function chooseDialogPlacement(container: HTMLElement): OgDialogPlacement {
  const rect = container.getBoundingClientRect();
  return {
    left: rect.left + container.clientLeft
      + Math.max(0, (container.clientWidth - DIALOG_SIZE) / 2),
    top: rect.top + container.clientTop
      + Math.max(0, (container.clientHeight - DIALOG_SIZE) / 2),
  };
}

export function OgColumnChooser({
  request, parent, positionParent, close, labels: overrides,
}: OgColumnChooserProps) {
  const labels = useMemo(() => ({ ...OG_DEFAULT_CHOOSER_LABELS, ...overrides }), [overrides]);
  const [search, setSearch] = useState('');
  const [positionVersion, setPositionVersion] = useState(0);
  const [expanded, setExpandedState] = useState<Set<string>>(() => new Set(request.expanded));
  const firstWidgetRef = useRef<HTMLButtonElement | HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const layerRef = useRef<HTMLDivElement | null>(null);
  useFixedViewportPosition(layerRef, 0, 0, true, positionVersion);
  const { tree, hidden, params } = request;
  const positionContainer = positionParent ?? parent;
  const placement = useMemo(
    () => chooseDialogPlacement(positionContainer),
    [positionContainer, positionVersion],
  );

  useEffect(() => {
    const reposition = (): void => setPositionVersion(version => version + 1);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    const observer = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(reposition);
    observer?.observe(positionContainer);
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
      observer?.disconnect();
    };
  }, [positionContainer]);

  useEffect(() => {
    setExpandedState(new Set(request.expanded));
  }, [request]);

  // postProcessPopup waits for the connected dialog DOM. Visibility/expansion
  // patches spread the request and keep the same callback identity; a fresh
  // open carries a new closure and re-fires exactly once.
  useLayoutEffect(() => {
    if (dialogRef.current) request.onPopupMount?.(dialogRef.current);
  }, [request.onPopupMount]);

  useEffect(() => {
    ensurePopupStyles();
    firstWidgetRef.current?.focus();
  }, []);

  const rows = useMemo(
    () => buildOgChooserRows(tree, { hidden, expanded, search }),
    [tree, hidden, expanded, search],
  );
  const rowFocus = useChooserRowFocus(rows);
  const global = triState(tree, hidden, search);
  const groupIds = useMemo(() => allGroupIds(tree), [tree]);
  const hasGroups = groupIds.length > 0;
  const allExpanded = groupIds.every(id => expanded.has(id));
  const expandHidden = params.suppressColumnExpandAll === true || !hasGroups;
  // Suppressed widgets stay mounted but hidden; with all three suppressed the
  // whole header row disappears, matching the reference dialog.
  const headerHidden = params.suppressColumnExpandAll === true
    && params.suppressColumnSelectAll === true
    && params.suppressColumnFilter === true;

  const changeExpansion = (next: Set<string>): void => {
    setExpandedState(next);
    request.onExpansionChange(next);
  };

  const onDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === 'Tab') routeChooserTab(event, rows.length);
  };

  const refForFirst = (node: HTMLButtonElement | HTMLInputElement | null, hiddenWidget: boolean): void => {
    if (node && !hiddenWidget && !firstWidgetRef.current) firstWidgetRef.current = node;
  };

  return createPortal(
    <div className="og-popup-layer" ref={layerRef}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-label={labels.chooseColumns}
        className="og-chooser-dialog"
        style={placement}
        onKeyDown={onDialogKeyDown}
        onFocus={rowFocus.onFocus}
        onBlur={rowFocus.onBlur}
      >
        <div
          className="og-chooser-title-bar"
          onMouseDown={event => event.preventDefault()}
        >
          <span className="og-chooser-title">{labels.chooseColumns}</span>
          <button
            type="button"
            className="og-chooser-close"
            aria-label={labels.close}
            onClick={close}
          >
            <span aria-hidden="true">✕</span>
          </button>
        </div>
        <div
          className="og-chooser-header"
          hidden={headerHidden || undefined}
          aria-hidden={headerHidden}
        >
          <div
            className="og-chooser-widget"
            hidden={expandHidden || undefined}
            aria-hidden={expandHidden}
          >
            <button
              type="button"
              ref={node => refForFirst(node, expandHidden)}
              className="og-chooser-expand"
              role="button"
              aria-label={allExpanded ? labels.collapseAll : labels.expandAll}
              aria-expanded={allExpanded}
              onClick={() => changeExpansion(allExpanded ? new Set() : new Set(groupIds))}
            >
              {allExpanded ? '▾' : '▸'}
            </button>
          </div>
          <div
            className="og-chooser-widget"
            hidden={params.suppressColumnSelectAll || undefined}
            aria-hidden={params.suppressColumnSelectAll === true}
          >
            <input
              type="checkbox"
              ref={(node) => {
                refForFirst(node, params.suppressColumnSelectAll === true);
                if (node) node.indeterminate = global === 'mixed';
              }}
              aria-label={labels.selectAll}
              checked={global === 'all'}
              onChange={() => request.onToggleAll(search)}
            />
          </div>
          <div
            className="og-chooser-widget og-chooser-search-widget"
            hidden={params.suppressColumnFilter || undefined}
            aria-hidden={params.suppressColumnFilter === true}
          >
            <div className="og-chooser-search-wrap">
              <input
                type="text"
                ref={node => {
                  refForFirst(node, params.suppressColumnFilter === true);
                  searchInputRef.current = node;
                }}
                className="og-chooser-search"
                aria-label={labels.searchColumns}
                placeholder={labels.searchPlaceholder}
                value={search}
                onChange={event => setSearch(event.target.value)}
              />
              {search !== '' && (
                <button
                  type="button"
                  className="og-chooser-clear"
                  aria-label={labels.clear}
                  onClick={() => {
                    setSearch('');
                    searchInputRef.current?.focus();
                  }}
                >
                  <span aria-hidden="true">✕</span>
                </button>
              )}
            </div>
          </div>
        </div>
        <div
          ref={rowFocus.treeRef}
          className="og-chooser-tree"
          role="tree"
          onKeyDown={event => {
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
            const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="treeitem"]'));
            const current = (event.target as Element).closest('[role="treeitem"]');
            const index = items.findIndex(item => item === current);
            const next = items[index + (event.key === 'ArrowDown' ? 1 : -1)];
            if (!next) return;
            event.preventDefault();
            next.focus();
          }}
        >
          <div className="og-chooser-empty" hidden={rows.length > 0 || undefined}>{labels.noMatches}</div>
          {rows.map((row) => {
            const indent = { paddingLeft: 8 + row.level * 16 };
            const checkedAttr = row.indeterminate ? 'mixed' : row.checked ? 'true' : 'false';
            return (
              <div
                key={row.id}
                role="treeitem"
                className="og-chooser-row"
                style={indent}
                aria-level={row.level + 1}
                aria-checked={checkedAttr}
                aria-expanded={row.group ? row.expanded : undefined}
                aria-label={`${row.label}${row.group ? labels.groupSuffix : labels.columnSuffix}`}
                tabIndex={-1}
                onKeyDown={event => {
                  if (row.group && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
                    event.preventDefault();
                    const shouldExpand = event.key === 'ArrowRight';
                    if (row.expanded !== shouldExpand) {
                      const next = new Set(expanded);
                      if (shouldExpand) next.add(row.id); else next.delete(row.id);
                      changeExpansion(next);
                    }
                    return;
                  }
                  if (event.target !== event.currentTarget || event.key !== ' ') return;
                  event.preventDefault();
                  if (row.visibilityLocked === true) return;
                  if (row.group) request.onToggleGroup(row.id, search);
                  else request.onToggleLeaf(row.id, !row.checked);
                }}
              >
                {row.group && (
                  <span
                    aria-hidden="true"
                    onClick={() => changeExpansion(toggleExpansion(expanded, row.id))}
                  >
                    {row.expanded ? '▾' : '▸'}
                  </span>
                )}
                <input
                  type="checkbox"
                  aria-label={row.checked ? labels.visibleHint : labels.hiddenHint}
                  ref={(node) => {
                    if (node) node.indeterminate = row.indeterminate;
                  }}
                  checked={row.checked}
                  disabled={row.visibilityLocked === true}
                  tabIndex={-1}
                  onChange={() => {
                    if (row.visibilityLocked === true) return;
                    if (row.group) request.onToggleGroup(row.id, search);
                    else request.onToggleLeaf(row.id, !row.checked);
                  }}
                />
                <span
                  className="og-chooser-row-label"
                  onClick={() => {
                    if (row.visibilityLocked === true) return;
                    if (row.group) request.onToggleGroup(row.id, search);
                    else request.onToggleLeaf(row.id, !row.checked);
                  }}
                >
                  {row.label}
                </span>
              </div>
            );
          })}
        </div>
        {tree.length > 0 && <div className="og-chooser-tab-guard" aria-hidden="true" tabIndex={0} />}
      </div>
    </div>,
    parent,
  );
}
