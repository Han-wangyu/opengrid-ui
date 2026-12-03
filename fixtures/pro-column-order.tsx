import React, { useState } from 'react';
import { ProGrid as ArcoGrid } from '@opengrid-ui/arco';
import { ProGrid as AntdGrid } from '@opengrid-ui/antd';
import type { GridRequest, ProColumn } from '@opengrid-ui/pro';

const row = { owner: 'Team A', name: 'Atlas', amount: 20, fee: 2, currency: 'USD', status: 'Open', region: 'East', note: 'Review' };
const columns: ProColumn<typeof row>[] = [
  { id: 'owner', title: 'Owner', pin: 'left', width: 100 },
  { id: 'name', title: 'Asset', width: 110 },
  { id: 'finance', title: 'Finance', columns: [
    { id: 'amount', title: 'Amount', width: 100 },
    { id: 'fee', title: 'Fee', width: 100, hidden: true },
    { id: 'currency', title: 'Currency', width: 110 },
  ] },
  { id: 'operations', title: 'Operations', columns: [
    { id: 'status', title: 'Status', width: 100 },
    { id: 'region', title: 'Region', width: 100 },
  ] },
  { id: 'note', title: 'Note', pin: 'right', width: 100 },
];

declare global {
  interface Window { columnPreferenceRequests?: number }
}
const request: GridRequest<typeof row> = async () => {
  window.columnPreferenceRequests = (window.columnPreferenceRequests ?? 0) + 1;
  return { rows: [row], total: 1 };
};

export function ProColumnOrderFixture({ controlled }: { controlled: boolean }) {
  const Component = controlled ? AntdGrid : ArcoGrid;
  const [order, setOrder] = useState<readonly string[]>([]);
  const [proposal, setProposal] = useState<readonly string[]>([]);
  const [accept, setAccept] = useState(false);
  const [exported, setExported] = useState('');
  return <section aria-label="Column preferences fixture">
    {controlled && <>
      <label><input type="checkbox" checked={accept} onChange={event => setAccept(event.currentTarget.checked)} />Apply order</label>
      <output aria-label="Proposed columns">{proposal.join(',')}</output>
    </>}
    <output aria-label="Exported columns">{exported}</output>
    <Component columns={columns} getRowId={value => value.name} request={request} label="Column preferences"
      selectable form={false} pager={false} gridLocale={controlled ? 'zh-CN' : 'en-US'}
      columnReordering={controlled ? { order, onOrderChange(next) {
        setProposal(next);
        if (accept) setOrder(next);
      } } : true}
      {...(!controlled && { persistence: { key: 'pro-column-order' } })}
      exportXlsx={snapshot => setExported(snapshot.columns.map(column => column.id).join(','))} />
  </section>;
}
