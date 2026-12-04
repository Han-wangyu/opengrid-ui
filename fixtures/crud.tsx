import React from 'react';
import type { TableColumnProps } from '@arco-design/web-react';
import type { ColumnType } from 'antd/es/table/interface';
import { fromArcoColumns, ProGrid as ArcoGrid } from '@opengrid-ui/arco';
import { fromAntdColumns, ProGrid as AntGrid } from '@opengrid-ui/antd';
import type { GridQuery, GridRequest, PreferenceStorage, ProColumn } from '@opengrid-ui/pro';

interface RecordRow {
  id: string;
  account: { name: string };
  status: 'Open' | 'Closed';
  amount: number;
}

const rows: RecordRow[] = [
  { id: 'invoice-1', account: { name: 'Lumen' }, status: 'Open', amount: 230 },
  { id: 'invoice-2', account: { name: 'Morrow' }, status: 'Closed', amount: 180 },
  { id: 'invoice-3', account: { name: 'Northwind' }, status: 'Open', amount: 450 },
  { id: 'invoice-4', account: { name: 'Pillar' }, status: 'Open', amount: 65 },
];
const arcoSource: TableColumnProps<RecordRow>[] = [
  { dataIndex: 'account.name', key: 'account', title: 'Account', fixed: 'left', width: '165px', ellipsis: true },
  { dataIndex: 'status', title: 'Status', width: 115, filters: [
    { text: 'Open', value: 'Open' }, { text: 'Closed', value: 'Closed' },
  ] },
  { dataIndex: 'amount', title: 'Amount', width: 120, align: 'right', sorter: true },
];
const antSource: ColumnType<RecordRow>[] = [
  { dataIndex: ['account', 'name'], key: 'account', title: 'Account', fixed: 'left', width: 165 },
  { dataIndex: 'status', title: 'Status', width: 115, filters: [
    { text: 'Open', value: 'Open' }, { text: 'Closed', value: 'Closed' },
  ] },
  { dataIndex: 'amount', title: 'Amount', width: 120, align: 'right', sorter: true },
];

const withSchema = (columns: readonly ProColumn<RecordRow>[]) => columns.map(column => (
  column.id === 'account' ? { ...column, query: true, copyable: true, tooltip: 'Customer account' }
  : column.id === 'amount' ? { ...column, valueType: 'money' as const }
  : column
));
const arcoColumns = withSchema(fromArcoColumns(arcoSource).columns);
const antColumns = withSchema(fromAntdColumns(antSource).columns);
const getId = (row: RecordRow) => row.id;
const tabs = [{ id: 'all', label: 'All records' }, { id: 'open', label: 'Open records' }];
const counts = async () => ({ all: 4, open: 3 });
const nestedTabs = [tabs[0]!, { ...tabs[1]!, children: [
  { id: 'priority', label: 'Priority' }, { id: 'standard', label: 'Standard' },
] }, { id: 'closed', label: 'Closed records' }];
const nestedCounts = async () => ({ all: 4, open: 3, priority: 2, standard: 1, closed: 1 });

const calls: { query: GridQuery; signal: AbortSignal }[] = [];
const controlledCalls: GridQuery[] = [];
const raceReplies = new Map<number, () => void>();
function releaseRaceReply(sequence: number) {
  const reply = raceReplies.get(sequence);
  raceReplies.delete(sequence);
  reply?.();
}
declare global {
  interface Window {
    __opengridCrud?: typeof calls;
    __releaseCrudReply?: typeof releaseRaceReply;
    categoryControl?: typeof controlledCalls;
  }
}
window.__opengridCrud = calls;
window.__releaseCrudReply = releaseRaceReply;
window.categoryControl = controlledCalls;

const request: GridRequest<RecordRow> = async (query, { signal }) => {
  calls.push({ query, signal });
  const sequence = calls.length;
  const race = new URLSearchParams(location.search).has('race');
  if (race && sequence <= 2) await new Promise<void>(resolve => raceReplies.set(sequence, resolve));
  else await new Promise(resolve => setTimeout(resolve, 5));
  return queryRows(query, race ? sequence : undefined);
};

const controlledRequest: GridRequest<RecordRow> = async query => {
  controlledCalls.push(query);
  return queryRows(query);
};

function queryRows(query: GridQuery, sequence?: number) {
  const name = query.filters.find(filter => filter.id === 'account')?.values[0];
  const status = query.filters.find(filter => filter.id === 'status')?.values[0];
  const filtered = rows.filter(row => (
    (query.activeTab === 'closed' ? row.status === 'Closed'
      : !query.activeTab || query.activeTab === 'all' || row.status === 'Open')
    && (query.activeTab !== 'priority' || row.amount >= 200)
    && (query.activeTab !== 'standard' || row.amount < 200)
    && (!name || row.account.name.toLowerCase().includes(String(name).toLowerCase()))
    && (!status || row.status === status)
  ));
  const order = query.sorting.find(sort => sort.id === 'amount');
  if (order) filtered.sort((a, b) => (order.desc ? -1 : 1) * (a.amount - b.amount));
  const start = (query.pagination.page - 1) * query.pagination.pageSize;
  return {
    rows: filtered.slice(start, start + query.pagination.pageSize).map(row => sequence !== undefined ? {
      ...row, account: { name: row.account.name + ' / request ' + sequence },
    } : row),
    total: filtered.length,
  };
}
const storage: PreferenceStorage = {
  async get() {
    await new Promise(resolve => setTimeout(resolve, 300));
    return { columnVisibility: { amount: false }, density: 'compact' };
  },
  set() {},
};
const persistence = { key: 'arco-fixture', storage };
const defaults = { page: 1, pageSize: 2 };
const urlSync = { namespace: 'records' };
const form = { autoSearch: 150 };

export function CrudFixtures({ scenario }: { scenario: string | null }) {
  const [activeTab, setActiveTab] = React.useState('all');
  const categoryNavigation = scenario === 'categories';
  const columnFilters = scenario === 'filters';
  const independentHistory = scenario === 'history';
  const categories = categoryNavigation ? nestedTabs : tabs;
  return <main style={{ maxWidth: 940, margin: '24px auto' }}>
    <section aria-label="Arco migration">
      <ArcoGrid
        columns={arcoColumns} request={request} requestCounts={categoryNavigation ? nestedCounts : counts} tabs={categories} getRowId={getId}
        defaultPagination={defaults} defaultActiveTab="all" urlSync={urlSync}
        {...(categoryNavigation ? { height: 88, rowHeight: 40 } : { persistence })}
        form={columnFilters ? {} : independentHistory ? { autoSearch: 30_000 } : form} selectable label="Invoices" gridLocale="en-US" mode="light"
      />
    </section>
    <section aria-label="Ant migration">
      {categoryNavigation && <button type="button" onClick={() => setActiveTab('closed')}>Change category from host</button>}
      <AntGrid
        columns={antColumns} getRowId={getId} activeTab={activeTab} tabs={categories}
        label="Controlled invoices" defaultPagination={defaults} mode="dark" selectable
        {...(independentHistory && { urlSync: { namespace: 'related' } })}
        {...(categoryNavigation || columnFilters
          ? { request: controlledRequest, gridLocale: columnFilters ? 'zh-CN' as const : 'en-US' as const }
          : { rows })}
      />
    </section>
  </main>;
}
