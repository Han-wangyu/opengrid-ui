import React, { useCallback, useMemo, useState } from 'react';
import type { Key } from 'react';
import { useGridStore } from '@opengrid-ui/core';
import type { GridColumn, GridRowSource } from '@opengrid-ui/core';
import { createStore } from '@opengrid-ui/core/engine';
import type { ExternalStore } from '@opengrid-ui/core/engine';
import { queryKey } from '../query/controller';
import type { QuerySnapshot } from '../query/controller';
import type { ProMessages } from './locale';
import type { ProGridProps } from './types';

const columnId = '__og_selection';
const empty: readonly Key[] = [];

function dataColumns(ids: readonly string[]) {
  return ids.filter(id => id !== columnId);
}

function selectionSource<T>(source: GridRowSource<T>): GridRowSource<T> {
  const { summarize, tree } = source;
  return {
    get length() { return source.length; },
    read: (start, end, ids, signal) => source.read(start, end, dataColumns(ids), signal),
    ...(summarize && { summarize: (ranges, signal) => summarize.call(source, ranges.map(range => ({
      ...range, columnIds: dataColumns(range.columnIds),
    })), signal) }),
    ...(tree && { tree: {
      peek: (start, end, ids) => tree.peek(start, end, dataColumns(ids)),
      read: (start, end, ids, signal) => tree.read(start, end, dataColumns(ids), signal),
    } }),
  };
}

interface BulkSelection {
  label: string;
  selected: ReadonlySet<Key>;
  selectedIds: readonly Key[];
  select(ids: readonly Key[]): void;
}

interface ViewportSelection<T> {
  source: GridRowSource<T> | undefined;
  ids: readonly Key[];
}

function BulkCheckbox({ label, ids, selected, selectedIds, select, disabled }: BulkSelection & {
  ids: readonly Key[]; disabled?: boolean;
}) {
  const checked = ids.length > 0 && ids.every(id => selected.has(id));
  const mixed = !checked && ids.some(id => selected.has(id));
  const ref = useCallback((node: HTMLInputElement | null) => { if (node) node.indeterminate = mixed; }, [mixed]);
  return <input ref={ref} type="checkbox" aria-label={label} checked={checked} disabled={disabled || !ids.length}
    onChange={event => {
      // Native activation clears indeterminate before a controlled host can accept the change.
      event.currentTarget.indeterminate = mixed;
      if (checked) {
        const keys = new Set(ids);
        select(selectedIds.filter(id => !keys.has(id)));
      } else select([...new Set([...selectedIds, ...ids])]);
    }} />;
}

function ViewportCheckbox<T>({ viewport, source, ...selection }: BulkSelection & {
  viewport: ExternalStore<ViewportSelection<T>>; source: GridRowSource<T>;
}) {
  const ids = useGridStore(viewport, scope => scope.source === source ? scope.ids : empty);
  return <BulkCheckbox {...selection} ids={ids} />;
}

export function useRowSelection<T>(props: ProGridProps<T>, state: QuerySnapshot<T>, rows: readonly T[], messages: ProMessages) {
  const { selectable, pageData, rowSelection, onRowSelectionChange, onVisibleRowIdsChange, getRowId } = props;
  const source = pageData ? undefined : props.source;
  const [local, setLocal] = useState(props.defaultRowSelection ?? empty);
  const [viewport] = useState(() => createStore<ViewportSelection<T>>({ source: undefined, ids: empty }));
  const displayedSource = useMemo(() => source && selectable ? selectionSource(source) : source, [source, selectable]);
  const report = source && selectable ? (ids: readonly Key[]) => {
    viewport.update(() => ({ source, ids }));
    onVisibleRowIdsChange?.(ids);
  } : onVisibleRowIdsChange;
  const selectedIds = rowSelection ?? local;
  const clear = () => select([]);
  function select(ids: readonly Key[]) {
    if (rowSelection === undefined) setLocal(ids);
    onRowSelectionChange?.(ids);
  }
  if (!selectable) return { source: displayedSource, selectedIds, report, clear, column: undefined };

  const selected = new Set(selectedIds);
  const bulk = { selected, selectedIds, select };
  const dataQuery = pageData ? pageData.query : state.dataQuery;
  const currentPage = dataQuery ? queryKey(dataQuery) === queryKey(state.query) :
    !!pageData && !pageData.loading && pageData.error == null;
  const column: GridColumn<T> = {
    id: columnId, width: 52, pin: 'left', reorderable: false,
    header: source ? <ViewportCheckbox {...bulk} viewport={viewport} source={source} label={messages.selectVisibleRows} /> :
      <BulkCheckbox {...bulk} label={messages.selectPage} ids={rows.map(getRowId)} disabled={!currentPage} />,
    value: (row, index, rowId) => {
      const id = rowId ?? getRowId(row, index);
      const checked = selected.has(id);
      return <input type="checkbox" aria-label={messages.selectRow} checked={checked} disabled={!source && !currentPage}
        onChange={() => select(checked ? selectedIds.filter(value => value !== id) : [...selectedIds, id])} />;
    },
  };
  return { source: displayedSource, selectedIds, report, clear, column };
}
