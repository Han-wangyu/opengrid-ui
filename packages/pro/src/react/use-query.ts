import { useEffect, useLayoutEffect, useRef } from 'react';
import { useGridStore } from '@opengrid-ui/core';
import { createQueryController } from '../query/controller';
import type { QueryController } from '../query/controller';
import { localResult } from '../query/local';
import { browserQueryHistory } from '../query/url';
import type { ProGridProps } from './types';

function queryProps<T>(props: ProGridProps<T>, useDefaults: boolean) {
  const pagination = useDefaults ? props.defaultPagination : props.pagination;
  const sorting = useDefaults ? props.defaultSorting : props.sorting;
  const filters = useDefaults ? props.defaultFilters : props.filters;
  const activeTab = useDefaults ? props.defaultActiveTab : props.activeTab;
  return {
    ...(pagination !== undefined && { pagination }),
    ...(sorting !== undefined && { sorting }),
    ...(filters !== undefined && { filters }),
    ...(activeTab !== undefined && { activeTab }),
  };
}

export function useQuery<T>(props: ProGridProps<T>) {
  const current = useRef(props);
  current.current = props;
  const controllerRef = useRef<QueryController<T>>();
  const { rows, request } = props;
  if (!controllerRef.current) {
    const mode = props.form && props.form.autoSearch;
    controllerRef.current = createQueryController({
      request(query, options) {
        const host = current.current;
        return host.request?.(query, options) ?? Promise.resolve(
          host.source ? { total: host.source.length, rows: [] } : localResult(host.rows ?? [], host.columns, query),
        );
      },
      requestCounts: props.requestCounts ? (filters, options) => current.current.requestCounts!(filters, options) : undefined,
      controlled: queryProps(props, false),
      defaults: queryProps(props, true),
      history: props.urlSync ? browserQueryHistory(props.urlSync === true ? undefined : props.urlSync) : undefined,
      restoreQuery: props.persistence?.restoreQuery ? () => props.persistence!.restoreQuery!(props.persistence!.key) : undefined,
      restoreTimeoutMs: props.persistence?.queryRestoreTimeoutMs,
      autoSearch: mode === true ? 260 : typeof mode === 'number' ? mode : undefined,
      onChange(query, patch, reason) {
        const host = current.current;
        if (patch.pagination) host.onPaginationChange?.(query.pagination);
        if (patch.sorting) host.onSortingChange?.(query.sorting);
        if (patch.filters) host.onFiltersChange?.(query.filters);
        if (patch.activeTab !== undefined) host.onActiveTabChange?.(query.activeTab);
        host.onQueryChange?.(query, reason);
      },
    });
  }
  const controller = controllerRef.current;
  const state = useGridStore(controller, value => value);
  useLayoutEffect(() => { controller.control(queryProps(props, false)); });
  const input = useRef(rows);
  useEffect(() => controller.activate(), [controller]);
  useEffect(() => {
    const previous = input.current;
    input.current = rows;
    if (!request && previous !== rows) controller.dispatch({}, 'refresh');
  }, [controller, rows, request]);
  return { controller, state };
}
