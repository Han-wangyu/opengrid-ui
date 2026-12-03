import React, { useRef, useState } from 'react';
import { ProGrid as ArcoGrid } from '@opengrid-ui/arco';
import { ProGrid as AntGrid } from '@opengrid-ui/antd';
import type { CellPatch, CellValue, EditAck } from '@opengrid-ui/core';
import { registerValueTypes } from '@opengrid-ui/pro';
import type { ProColumn } from '@opengrid-ui/pro';

type SheetRow = { id: string } & Record<string, CellValue>;
const starting: SheetRow[] = [
  { id: '1', name: 'Ada', status: 'open', balance: null, units: 2, period: '2026-11-10/2026-11-12' },
  { id: '2', name: 'Grace', status: 'closed', balance: 10, units: 4, period: null },
];
const columns: ProColumn<SheetRow>[] = [
  { id: 'name', title: 'Name', editable: false, width: 96 },
  { id: 'status', title: 'Status', valueType: 'select', valueEnum: [
    { label: 'Open', value: 'open' }, { label: 'Closed', value: 'closed' },
  ], width: 132 },
  { id: 'balance', title: 'Balance', valueType: 'money', width: 116 },
  { id: 'units', title: 'Units', valueType: 'fixture-units', width: 140 },
  { id: 'period', title: 'Period', valueType: 'dateRange', width: 340 },
];

registerValueTypes({
  'fixture-units': {
    render: ({ value }) => `${value} units`,
    editor: ({ label, value, update }) => <input aria-label={label} type="number" value={String(value ?? '')}
      onChange={event => update(event.currentTarget.value === '' ? [] : [event.currentTarget.valueAsNumber])} />,
  },
});

export function SchemaSheetFixture({ ant = false }: { ant?: boolean }) {
  const [rows, setRows] = useState(starting);
  const current = useRef(starting);
  const [revision, setRevision] = useState(0);
  const rev = useRef(0);
  const [lastEdit, setLastEdit] = useState('');
  const [error, setError] = useState('');

  async function commit(patches: readonly CellPatch[]): Promise<EditAck> {
    const inverse: CellPatch[] = [];
    const next = current.current.map(row => {
      let updated = row;
      for (const patch of patches) {
        if (patch.rowId !== row.id) continue;
        inverse.push({ rowId: row.id, columnId: patch.columnId, value: updated[patch.columnId] ?? null });
        updated = { ...updated, [patch.columnId]: patch.value };
      }
      return updated;
    });
    current.current = next;
    const revision = ++rev.current;
    setRows(next);
    setRevision(revision);
    setLastEdit(JSON.stringify(patches));
    return { txId: String(revision), revision, inverse };
  }

  const Grid = ant ? AntGrid : ArcoGrid;
  return <>
    <Grid label="Schema editing" gridLocale={ant ? 'zh-CN' : 'en-US'} rows={rows} getRowId={row => row.id} columns={columns}
      toolbar={false} spreadsheet={{
        commit,
        validate: patch => patch.columnId === 'balance' && Number(patch.value) < 0 ? 'Balance must be nonnegative' : true,
        onError: error => setError(String(error)),
      }} />
    <output aria-label="Revision">{revision}</output>
    <output aria-label="Last edit">{lastEdit}</output>
    {error && <p role="alert">{error}</p>}
  </>;
}
