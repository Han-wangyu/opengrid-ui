import React, { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { Key } from 'react';
import { Grid } from '@opengrid-ui/core';
import type { GridColumn, GridHandle } from '@opengrid-ui/core';
import { usePreferences } from '../persistence/use-preferences';
import type { ColumnPreferences } from '../persistence/preferences';
import { columnTreeIds, mergeHeaderOrder } from '../schema/column-order';
import { leafColumns } from '../schema/columns';
import { Toolbar } from '../toolbar/toolbar';
import { downloadCSV } from '../toolbar/export';
import { useWorkbookExport } from '../toolbar/use-workbook-export';
import { OpenGridContext } from './api';
import type { OpenGridApi } from './api';
import { renderColumns } from './cells';
import { useGridEnvironment } from './environment';
import { messagesFor } from './locale';
import { Pager } from './pager';
import { QueryForm } from './query-form';
import { schemaSpreadsheet } from './schema-spreadsheet';
import { Tabs, useTabPanel } from './tabs';
import type { ProGridProps } from './types';
import { useQuery } from './use-query';

const heights = { compact: 30, normal: 38, comfortable: 48 };
const EMPTY_IDS: readonly Key[] = [];
const RENDERED_COLUMN_ORDER: readonly string[] = [];

export function ProGrid<T>(props: ProGridProps<T>) {
  const { columns, tabs, form, persistence, pageData, label, handle, locale, selectable, getRowId } = props;
  const source = pageData ? undefined : props.source;
  const env = useGridEnvironment();
  const language = typeof locale === 'string' ? locale : env.locale;
  const messages = messagesFor(env.locale, locale);
  const { state, controller, refresh } = useQuery(props);
  const [selected, setSelected] = useState(props.defaultRowSelection ?? EMPTY_IDS);
  const [fullscreen, setFullscreen] = useState(false);
  const [filter, setFilter] = useState<string>();
  const workbook = useWorkbookExport(props);
  const selectedIds = props.rowSelection ?? selected;
  const selection = new Set(selectedIds);
  const grid = useRef<GridHandle<T>>(null);
  const rows = pageData?.rows ?? state.data?.rows ?? [];
  const total = pageData?.total ?? state.data?.total ?? 0;
  const refreshAction = pageData && !pageData.refresh ? undefined : refresh;
  const leaves = useMemo(() => leafColumns(columns), [columns]);
  const schemaById = useMemo(() => new Map(leaves.map(column => [column.id, column])), [leaves]);
  const headerOptions = typeof props.columnReordering === 'object' ? props.columnReordering : undefined;
  const columnOrder = props.columnOrder ?? headerOptions?.order;
  const defaultColumnOrder = props.defaultColumnOrder ?? headerOptions?.defaultOrder;
  const { preferences, change } = usePreferences({
    defaults: {
      ...(props.defaultDensity && { density: props.defaultDensity }),
      ...(props.defaultColumnSizing && { columnSizing: props.defaultColumnSizing }),
      ...(defaultColumnOrder && { columnOrder: defaultColumnOrder }),
      ...(props.defaultColumnVisibility && { columnVisibility: props.defaultColumnVisibility }),
      columnPinning: props.defaultColumnPinning ?? {
        left: leaves.filter(column => column.pin === 'left').map(column => column.id),
        right: leaves.filter(column => column.pin === 'right').map(column => column.id),
      },
    },
    controlled: {
      ...(props.density && { density: props.density }),
      ...(props.columnSizing && { columnSizing: props.columnSizing }),
      ...(columnOrder && { columnOrder }),
      ...(props.columnVisibility && { columnVisibility: props.columnVisibility }),
      ...(props.columnPinning && { columnPinning: props.columnPinning }),
    },
    persistence,
    onChange<K extends keyof ColumnPreferences>(key: K, value: ColumnPreferences[K]) {
      const callbacks: { [K in keyof ColumnPreferences]-?: ((next: ColumnPreferences[K]) => void) | undefined } = {
        density: props.onDensityChange, columnSizing: props.onColumnSizingChange,
        columnOrder: props.onColumnOrderChange ?? headerOptions?.onOrderChange, columnVisibility: props.onColumnVisibilityChange,
        columnPinning: props.onColumnPinningChange,
      };
      (callbacks[key] as ((next: ColumnPreferences[K]) => void) | undefined)?.(value);
    },
  });

  const page = state.query.pagination.page;
  const tab = state.query.activeTab;
  const tabPanel = useTabPanel(tabs, tab);
  useEffect(() => { grid.current?.scrollToRow(0); }, [tab, page]);
  useEffect(() => {
    if (!fullscreen) return;
    function escape(event: KeyboardEvent) { if (event.key === 'Escape') setFullscreen(false); }
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [fullscreen]);

  const resetSelection = () => selectRows([]);
  function selectRows(next: readonly Key[]) {
    if (props.rowSelection === undefined) setSelected(next);
    props.onRowSelectionChange?.(next);
  }
  const pageIds = selectable ? rows.map(getRowId) : [];
  const allChecked = pageIds.length > 0 && pageIds.every(id => selection.has(id));
  function togglePage() {
    if (allChecked) selectRows(selectedIds.filter(id => !pageIds.includes(id)));
    else selectRows([...new Set([...selectedIds, ...pageIds])]);
  }

  const rendered = renderColumns(columns, {
    environment: env, messages, locale: language, prefs: preferences,
    filter: id => setFilter(value => value === id ? undefined : id),
  });
  const settingsColumns = props.toolbar === false ? [] :
    mergeHeaderOrder(columns, preferences.columnOrder, columnTreeIds(rendered)).map(id => schemaById.get(id)!);
  if (selectable) {
    const selectionColumn: GridColumn<T> = {
      id: '__og_selection', width: 52, pin: 'left', reorderable: false,
      header: <input type="checkbox" aria-label={messages.selectPage} checked={allChecked} onChange={togglePage} />,
      value: (row, index) => {
        const id = getRowId(row, index);
        const checked = selection.has(id);
        return <input type="checkbox" aria-label={messages.selectRow} checked={checked}
          onChange={() => selectRows(checked ? selectedIds.filter(value => value !== id) : [...selectedIds, id])} />;
      },
    };
    rendered.unshift(selectionColumn);
  }

  const api: OpenGridApi<T> = {
    query: state.query, refresh,
    scrollToRow: index => grid.current?.scrollToRow(index),
    getTable: () => grid.current?.table,
  };
  useImperativeHandle(handle, () => ({
    get table() { return grid.current!.table; },
    scrollToRow: api.scrollToRow,
  }));

  const snapshot = () => {
    const table = grid.current?.table;
    const visible = table
      ? [...table.getLeftLeafColumns(), ...table.getCenterLeafColumns(), ...table.getRightLeafColumns()]
        .flatMap(column => schemaById.get(column.id) ?? [])
      : leaves.filter(column => preferences.columnVisibility[column.id] ?? !column.hidden);
    return { rows: [...rows], columns: visible, query: (pageData ? pageData.query : state.dataQuery) ?? state.query };
  };
  const spreadsheet = props.spreadsheet && {
    ...schemaSpreadsheet(leaves, props.spreadsheet, language),
    labels: { ...messages.spreadsheet, ...props.spreadsheet.labels },
    ...(props.cellSelection && { selections: props.cellSelection }),
    ...(props.defaultCellSelection && { defaultSelections: props.defaultCellSelection }),
    ...(props.onCellSelectionChange && { onSelectionChange: props.onCellSelectionChange }),
  };
  const queryFields = leaves.filter(column => column.query);
  const filterColumn = leaves.find(column => column.id === filter);
  const loading = pageData ? !!pageData.loading : state.status === 'idle' || state.status === 'loading';
  const failed = pageData ? pageData.error != null : state.status === 'error';
  const initialLoading = loading && (pageData ? rows.length === 0 : !state.data && !source);
  const empty = pageData ? !loading && !failed && total === 0 : state.status === 'ready' && total === 0;
  const height = fullscreen ? Math.max(280, window.innerHeight - 264) : props.height;
  return <OpenGridContext.Provider value={api as unknown as OpenGridApi<unknown>}>
    <div className={['og-pro', fullscreen && 'og-pro-fullscreen', props.className].filter(Boolean).join(' ')} style={props.style} lang={language}>
      {tabs?.length ? <Tabs items={tabs} path={tabPanel.path} panel={tabPanel.id} counts={state.counts.data} label={messages.tabList}
        change={activeTab => controller.dispatch({ activeTab }, 'tab')} /> : null}
      {state.counts.status === 'error' && <button type="button" onClick={controller.retryCounts}>{messages.retryCounts}</button>}
      {form !== false && queryFields.length > 0 && <QueryForm fields={queryFields} options={form ?? {}} draft={state.draft}
        locale={language} messages={messages} change={controller.draft} submit={controller.submit} reset={controller.resetFilters} />}
      {props.toolbar !== false && <Toolbar
        messages={messages} prefs={preferences} columns={settingsColumns} change={change}
        loading={loading} updatedAt={pageData ? pageData.updatedAt : state.updatedAt} locale={language} fullscreen={fullscreen}
        refresh={refreshAction} toggle={() => setFullscreen(value => !value)} csv={() => downloadCSV(snapshot())} slot={props.renderToolbar}
        xlsx={workbook.start ? () => { void workbook.start?.(snapshot()); } : undefined}
        exporting={workbook.status === 'running'} cancelExport={workbook.cancel}
      />}
      {filterColumn && <QueryForm fields={[filterColumn]} options={{}} draft={state.draft} locale={language} messages={messages}
        change={controller.draft} submit={() => { controller.submit(); setFilter(undefined); }}
        reset={() => {
          controller.dispatch({ filters: state.query.filters.filter(item => item.id !== filterColumn.id) }, 'filter');
          setFilter(undefined);
        }}
      />}
      {selectable && selectedIds.length > 0 && <div className="og-pro-batch" role="status">
        {props.batchAlertRender?.({ ids: selectedIds, clear: resetSelection }) ??
          <><span>{selectedIds.length} {messages.selected}</span><button type="button" onClick={resetSelection}>{messages.clear}</button></>}
      </div>}
      {workbook.status === 'failed' && <p role="alert">{messages.exportError}</p>}
      {failed && <div className="og-pro-state" role="alert">{messages.error}
        {refreshAction && <button type="button" onClick={refreshAction} disabled={loading}>{messages.retry}</button>}
      </div>}
      <div aria-busy={loading} {...(tabPanel.id && {
        id: tabPanel.id, role: 'tabpanel', tabIndex: 0, 'aria-labelledby': tabPanel.labelledBy,
        'aria-label': tabPanel.labelledBy ? undefined : label ?? messages.label,
      })}>
        {initialLoading && <div className="og-pro-skeleton" role="status">{messages.loading}</div>}
        <Grid<T> columns={rendered} rows={rows} {...(source && { source })} getRowId={getRowId} handle={grid}
          label={label ?? messages.label} {...(height !== undefined && { height })}
          {...(props.getRowHeight && { getRowHeight: props.getRowHeight })}
          {...(props.pinnedTopRows && { pinnedTopRows: props.pinnedTopRows })}
          {...(props.pinnedBottomRows && { pinnedBottomRows: props.pinnedBottomRows })}
          {...(props.cellSpans && { cellSpans: props.cellSpans })}
          {...(props.getChildren && { getChildren: props.getChildren })}
          {...(props.renderDetail && { renderDetail: props.renderDetail })}
          {...(props.detailHeight !== undefined && { detailHeight: props.detailHeight })}
          {...(props.expanded && { expanded: props.expanded })}
          {...(props.defaultExpanded && { defaultExpanded: props.defaultExpanded })}
          {...(props.onExpandedChange && { onExpandedChange: props.onExpandedChange })}
          {...(props.onRowMove && { onRowMove: props.onRowMove })}
          rowLabels={{ expand: messages.expandRow, collapse: messages.collapseRow, drag: messages.dragRow, ...props.rowLabels }}
          {...(props.onViewportError && { onViewportError: props.onViewportError })}
          {...(spreadsheet && { spreadsheet })}
          {...(props.columnReordering && { columnReordering: {
            order: RENDERED_COLUMN_ORDER,
            onOrderChange: (ids: readonly string[]) => change('columnOrder', mergeHeaderOrder(columns, preferences.columnOrder, ids)),
            labels: { ...messages.columnReordering, ...headerOptions?.labels },
          } })}
          rowHeight={props.rowHeight ?? heights[preferences.density]} columnWidths={preferences.columnSizing}
          onColumnWidthsChange={value => change('columnSizing', value)}
          sorting={state.query.sorting} onSortChange={sorting => controller.dispatch({ sorting }, 'sort')}
        />
        {empty && <div className="og-pro-state">{props.empty ?? messages.empty}</div>}
      </div>
      {!source && props.pager !== false && <Pager pagination={state.query.pagination} total={total} messages={messages}
        change={pagination => controller.dispatch({ pagination }, 'pagination')} />}
    </div>
  </OpenGridContext.Provider>;
}
