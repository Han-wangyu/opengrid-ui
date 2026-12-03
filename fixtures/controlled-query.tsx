import React, { useState } from 'react';
import { ProGrid as ArcoGrid } from '@opengrid-ui/arco';
import { ProGrid as AntGrid } from '@opengrid-ui/antd';
import type { GridQuery, GridRequest, Pagination, ProColumn } from '@opengrid-ui/pro';

interface Row { id: string; description: string }
const columns: ProColumn<Row>[] = [{ id: 'description', title: 'Query result' }];
const tabs = [{ id: 'all', label: 'All records' }, { id: 'open', label: 'Open records' }];
const initialPage = { page: 3, pageSize: 2 };
const getId = (row: Row) => row.id;
const calls: GridQuery[] = [];

declare global { interface Window { controlledQueryRequests?: GridQuery[] } }
window.controlledQueryRequests = calls;

const request: GridRequest<Row> = async query => {
  calls.push(query);
  const id = query.activeTab + ' ' + query.pagination.page;
  return { rows: [{ id, description: 'Result ' + id }], total: 8 };
};

export function ControlledQueryFixture({ antd }: { antd: boolean }) {
  const [activeTab, setActiveTab] = useState<string | null>('all');
  const [pagination, setPagination] = useState(initialPage);
  const [requestedTab, requestTab] = useState<string | null>();
  const [requestedPage, requestPage] = useState<Pagination>();
  const Grid = antd ? AntGrid : ArcoGrid;
  return <>
    <button type="button" disabled={requestedTab === undefined} onClick={() => {
      if (requestedTab === undefined) return;
      setActiveTab(requestedTab);
      requestTab(undefined);
    }}>Accept category</button>
    <button type="button" disabled={!requestedPage} onClick={() => {
      if (!requestedPage) return;
      setPagination(requestedPage);
      requestPage(undefined);
    }}>Accept page</button>
    <Grid columns={columns} tabs={tabs} request={request} getRowId={getId} label="Controlled query"
      activeTab={activeTab} pagination={pagination} onActiveTabChange={requestTab} onPaginationChange={requestPage}
      urlSync={{ namespace: 'atomic' }} gridLocale="en-US" />
  </>;
}
