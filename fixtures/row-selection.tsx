import React, { useRef, useState } from 'react';
import type { Key } from 'react';
import { ProGrid } from '@opengrid-ui/arco';
import type { GridRow, GridRowSource } from '@opengrid-ui/core';
import type { GridRequest, ProColumn } from '@opengrid-ui/pro';

type Row = { id: string; title: string };
const columns: ProColumn<Row>[] = [{ id: 'title', title: 'Title' }];
const rows = ['Ada', 'Grace', 'Katherine', 'Margaret'].map(title => ({ id: title.toLowerCase(), title }));
const pagination = { page: 1, pageSize: 2 };
const pinned = [{ id: 'summary', title: 'Summary' }];
const getRowId = (row: Row) => row.id;
const options = { label: 'Selection grid', gridLocale: 'en-US', columns, getRowId, form: false, selectable: true } as const;

function batchAlertRender({ ids, clear }: { ids: readonly Key[]; clear(): void }) {
  return <><span data-testid="selection">{ids.join(',')}</span><button onClick={clear}>Clear batch</button></>;
}

function Controlled() {
  const [selected, setSelected] = useState<readonly Key[]>(['ada']);
  const [proposal, propose] = useState<readonly Key[]>([]);
  return <>
    <output aria-label="Selection proposal">{proposal.join(',')}</output>
    <button onClick={() => setSelected(proposal)}>Accept selection</button>
    <ProGrid {...options} rows={rows} pinnedTopRows={pinned} defaultPagination={pagination}
      rowSelection={selected} onRowSelectionChange={propose} batchAlertRender={batchAlertRender} />
  </>;
}

function Delayed() {
  const pending = useRef<{ resolve(): void; reject(): void } | undefined>(undefined);
  const request: GridRequest<Row> = query => new Promise((resolve, reject) => {
    const start = (query.pagination.page - 1) * query.pagination.pageSize;
    pending.current = {
      resolve: () => resolve({ rows: rows.slice(start, start + query.pagination.pageSize), total: rows.length }),
      reject: () => reject(new Error('Offline')),
    };
  });
  return <>
    <button onClick={() => pending.current?.resolve()}>Receive page</button>
    <button onClick={() => pending.current?.reject()}>Fail page</button>
    <ProGrid {...options} request={request} defaultPagination={pagination} batchAlertRender={batchAlertRender} />
  </>;
}

function Viewport() {
  const pending = useRef<(() => void) | undefined>(undefined);
  const [projection, setProjection] = useState('');
  const [source] = useState<GridRowSource<Row>>(() => ({
    length: 700,
    read(start, end, ids) {
      setProjection(ids.join(','));
      const result: GridRow<Row>[] = Array.from({ length: end - start }, (_, offset) => {
        const row = start + offset;
        return { id: `key-${row}`, value: { id: `payload-${row}`, title: `Record ${row}` } };
      });
      if (start === 0) return Promise.resolve(result);
      return new Promise(resolve => { pending.current = () => resolve(result); });
    },
  }));
  return <>
    <output aria-label="Requested columns">{projection}</output>
    <button onClick={() => pending.current?.()}>Receive window</button>
    <ProGrid {...options} source={source} pinnedTopRows={pinned} height={186} rowHeight={30}
      batchAlertRender={batchAlertRender} />
  </>;
}

export function RowSelectionFixture({ mode }: { mode: string | null }) {
  if (mode === 'request') return <Delayed />;
  if (mode === 'source') return <Viewport />;
  return <Controlled />;
}
