import React, { useState } from 'react';
import { Grid } from '@opengrid-ui/core';
import type { GridColumn, SortColumn } from '@opengrid-ui/core';

const rows = [{ id: 'A-104', account: 'Lumen', region: 'East', amount: 230, units: 2, state: 'Paid' }];
type Invoice = typeof rows[number];
const columns: GridColumn<Invoice>[] = [
  { id: 'id', header: 'ID', pin: 'left', width: 80, value: row => row.id },
  { id: 'client', header: 'Client', columns: [
    { id: 'account', header: 'Account', width: 128, value: row => row.account },
    { id: 'region', header: 'Region', width: 112, value: row => row.region },
  ] },
  { id: 'metrics', header: 'Metrics', columns: [
    { id: 'amount', header: 'Amount', width: 124, value: row => row.amount, sortable: true },
    { id: 'units', header: 'Units', width: 110, value: row => row.units },
  ] },
  { id: 'state', header: 'State', pin: 'right', width: 80, value: row => row.state },
];
const initial = ['region', 'account'];

export function ColumnOrderFixture({ controlled }: { controlled: boolean }) {
  const [accepted, setAccepted] = useState(initial as readonly string[]);
  const [proposal, setProposal] = useState<readonly string[]>([]);
  const [replace, setReplace] = useState(false);
  const [sorting, setSorting] = useState<readonly SortColumn[]>([]);
  return <>
    {controlled && <>
      <label><input type="checkbox" checked={replace} onChange={event => setReplace(event.currentTarget.checked)} /> Apply column changes</label>
      <button type="button" onClick={() => setAccepted(initial)}>Reset column order</button>
    </>}
    <p aria-label="Proposed order">{proposal.join(',')}</p>
    <Grid columns={columns} rows={rows} getRowId={row => row.id} label="Invoices"
      sorting={sorting} onSortChange={setSorting} style={{ maxWidth: 690 }}
      columnReordering={{
        ...(controlled ? { order: accepted } : { defaultOrder: initial }),
        onOrderChange(next) {
          setProposal(next);
          if (replace) setAccepted(next);
        },
      }}
    />
  </>;
}
