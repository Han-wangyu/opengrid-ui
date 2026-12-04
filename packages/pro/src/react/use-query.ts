import { useEffect, useLayoutEffect, useRef } from 'react';
import { useGridStore } from '@opengrid-ui/core';
import { createQueryController } from '../query/controller';
import type { QueryController } from '../query/controller';
import { browserQueryHistory } from '../query/url';
import { createLocalQuery } from '../worker/local-client';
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
  const runtime = useRef<{ controller: QueryController<T>; local: ReturnType<typeof createLocalQuery<T>> }>();
  const { rows, columns, request, source, pageData } = props;
  const provider = pageData ? 'page' : request ? 'request' : source ? 'source' : 'rows';
  if (!runtime.current) {
    const mode = props.form && props.form.autoSearch;
    const local = createLocalQuery<T>();
    const controller = createQueryController<T>({
      isHostPage: () => current.current.pageData !== undefined,
      request(query, { signal }) {
        const host = current.current;
        if (host.request) return host.request(query, { signal });
        if (host.source) return Promise.resolve({ total: host.source.length, rows: [] });
        return local.run(host.rows ?? [], host.columns, query, signal);
      },
      requestCounts: props.requestCounts ? (filters, options) => current.current.requestCounts!(filters, options) : undefined,
      controlled: queryProps(props, false),
      defaults: queryProps(props, true),
      history: props.urlSync ? browserQueryHistory(props.urlSync === true ? undefined : props.urlSync) : undefined,
      restoreQuery: props.persistence?.restoreQuery ? () => props.persistence!.restoreQuery!(props.persistence!.key) : undefined,
      restoreTimeoutMs: props.persistence?.queryRestoreTimeoutMs,
      onDeactivate: local.invalidate,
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
    runtime.current = { controller, local };
  }
  const { controller, local } = runtime.current;
  const state = useGridStore(controller, value => value);
  useLayoutEffect(() => { controller.control(queryProps(props, false)); });
  const input = useRef({ rows, columns, provider });
  useEffect(() => controller.activate(), [controller]);
  useEffect(() => {
    const previous = input.current;
    input.current = { rows, columns, provider };
    if (previous.provider !== provider) {
      local.invalidate();
      controller.reload();
    } else if (provider === 'rows' && (previous.rows !== rows || (rows && previous.columns !== columns))) {
      controller.reload();
    }
  }, [controller, local, columns, rows, provider]);
  function refresh() {
    const host = current.current;
    if (host.pageData) return host.pageData.refresh?.();
    if (host.request || host.source) return controller.dispatch({}, 'refresh');
    local.invalidate();
    controller.reload('refresh');
  }
  return { controller, state, refresh };
}
