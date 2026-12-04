import React, { useState } from 'react';
import { ProGrid as ArcoGrid } from '@opengrid-ui/arco';
import { ProGrid as AntGrid } from '@opengrid-ui/antd';
import type { GridQuery, GridRequest, PersistenceOptions, ProColumn, QueryPatch, TabCountRequest } from '@opengrid-ui/pro';

interface Row { id: string; description: string }
const columns: ProColumn<Row>[] = [{ id: 'description', title: 'Query result' }];
const tabs = [{ id: 'mount', label: 'All records' }, { id: 'ready', label: 'Open records' }];
const localRows = [{ id: 'initial', description: 'Initial local rows' }];
const getId = (row: Row) => row.id;
const startup = { restores: 0, requests: [] as GridQuery[], counts: [] as GridQuery['filters'][] };
declare global { interface Window { queryStartup?: typeof startup } }
window.queryStartup = startup;

let finishRestore: (query: QueryPatch) => void = () => {};
const persistence: PersistenceOptions = {
  key: 'startup-fixture',
  queryRestoreTimeoutMs: 15_000,
  restoreQuery() {
    startup.restores++;
    return new Promise<QueryPatch>(resolve => { finishRestore = resolve; });
  },
};

const request: GridRequest<Row> = async query => {
  startup.requests.push(query);
  const id = query.activeTab + ' ' + query.pagination.page;
  return { rows: [{ id, description: 'Result ' + id }], total: 40 };
};

const requestCounts: TabCountRequest = async filters => {
  startup.counts.push(filters);
  return { ready: 4 };
};

export function QueryStartupFixture({ antd }: { antd: boolean }) {
  const [activeTab, setActiveTab] = useState('mount');
  const Grid = antd ? AntGrid : ArcoGrid;
  return <>
    <button type="button" onClick={() => setActiveTab('ready')}>Connect remote provider</button>
    <button type="button" onClick={() => finishRestore({
      activeTab: 'saved',
      pagination: { page: 6, pageSize: 2 },
      filters: [{ id: 'description', values: ['Open'] }],
    })}>Restore saved search</button>
    <Grid columns={columns} tabs={tabs} getRowId={getId} label="Startup query"
      {...(activeTab === 'ready' ? { request } : { rows: localRows })}
      activeTab={activeTab} requestCounts={requestCounts} persistence={persistence}
      defaultSorting={[{ id: 'description', desc: true }]} urlSync={{ namespace: 'startup' }} gridLocale="en-US" />
  </>;
}
