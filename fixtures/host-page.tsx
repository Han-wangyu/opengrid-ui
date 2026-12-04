import React, { useRef, useState } from 'react';
import { ProGrid } from '@opengrid-ui/arco';
import type { GridRequest, Pagination, ProColumn, ProGridPage, QueryResult } from '@opengrid-ui/pro';

type Row = { id: string; title: string };
const columns: ProColumn<Row>[] = [{ id: 'title', title: 'Title' }];
const id = (row: Row) => row.id;
const initial = { page: 3, pageSize: 10 };

export function HostPageFixture({ switched }: { switched: boolean }) {
  const [host, setHost] = useState(!switched);
  const [pagination, setPagination] = useState<Pagination>(initial);
  const [displayed, setDisplayed] = useState(initial);
  const [status, setStatus] = useState<'ready' | 'error' | 'empty'>('ready');
  const [updates, setUpdates] = useState(0);
  const [calls, setCalls] = useState(0);
  const [aborts, setAborts] = useState(0);
  const [exported, setExported] = useState('');
  const [pager, setPager] = useState(true);
  const complete = useRef<((result: QueryResult<Row>) => void) | undefined>(undefined);
  const request: GridRequest<Row> = (_, { signal }) => {
    setCalls(value => value + 1);
    signal.addEventListener('abort', () => setAborts(value => value + 1), { once: true });
    return new Promise(resolve => { complete.current = resolve; });
  };
  const rows = Array.from({ length: status === 'empty' ? 0 : 10 }, (_, index) => {
    const number = (displayed.page - 1) * displayed.pageSize + index + 1;
    return { id: String(number), title: 'Host record ' + number };
  });
  const pageData: ProGridPage<Row> = {
    rows, total: status === 'empty' ? 0 : 65, loading: status === 'ready' && pagination !== displayed,
    ...(status === 'error' && { error: new Error('Host request failed') }),
    query: { pagination: displayed, sorting: [], filters: [], activeTab: null },
    refresh() { setUpdates(value => value + 1); setStatus('ready'); },
  };

  return <>
    <output aria-label="Provider calls">{calls}</output>
    <output aria-label="Provider aborts">{aborts}</output>
    <output aria-label="Host reloads">{updates}</output>
    <output aria-label="Requested page">{pagination.page}</output>
    <output aria-label="Exported page">{exported}</output>
    <button type="button" onClick={() => setHost(value => !value)}>Switch provider</button>
    <button type="button" onClick={() => complete.current?.({ total: 1, rows: [{ id: 'remote', title: 'Remote record' }] })}>
      Resolve provider
    </button>
    <button type="button" onClick={() => { setDisplayed(pagination); setStatus('ready'); }}>Apply host response</button>
    <button type="button" onClick={() => setStatus('error')}>Fail host response</button>
    <button type="button" onClick={() => setStatus('empty')}>Empty host response</button>
    <button type="button" onClick={() => setPager(false)}>Use host pager</button>
    <ProGrid label="Managed pages" columns={columns} getRowId={id} form={false} gridLocale="en-US" selectable
      request={request} {...(host && { pageData })} pagination={pagination} onPaginationChange={setPagination} pager={pager}
      exportXlsx={({ query, rows: visible }) => setExported(`${query.pagination.page}: ${visible[0]?.title}`)} />
  </>;
}
