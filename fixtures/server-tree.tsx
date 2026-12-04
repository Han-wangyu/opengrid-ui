import React, { useRef, useState } from 'react';
import { Grid } from '@opengrid-ui/core';
import type { GridColumn, GridHandle } from '@opengrid-ui/core';
import { useServerTree } from '@opengrid-ui/plugin-pivot';
import type { BlockRequest, BlockResult, ServerQuery } from '@opengrid-ui/plugin-pivot';

interface Account {
  id: string;
  name: string;
  amount: number;
  group?: string;
}

const id = (row: Account) => row.id;
const group = (row: Account) => row.group;
const columns: GridColumn<Account>[] = [
  { id: 'name', header: 'Account', pin: 'left', width: 240, value: row => row.name },
  { id: 'amount', header: 'Amount', width: 180, value: row => row.amount },
];

async function fetchRows({ signal, ...block }: BlockRequest): Promise<BlockResult<Account>> {
  const ignoresAbort = new URLSearchParams(location.search).has('ignore-abort');
  const response = await fetch('/__opengrid/server-tree', {
    method: 'POST', body: JSON.stringify(block), ...(ignoresAbort ? {} : { signal }),
  });
  if (!response.ok) throw new Error('Server request failed');
  return response.json() as Promise<BlockResult<Account>>;
}

export function ServerTreeFixture() {
  const [north, setNorth] = useState(false);
  const query = useRef<ServerQuery>({ groups: ['region', 'segment'] });
  const handle = useRef<GridHandle<Account>>(null);
  const { source, pending, error, retry } = useServerTree({ id, group, fetch: fetchRows, blockSize: 16 }, query.current);

  return <main style={{ maxWidth: 720, margin: '20px auto' }}>
    <button type="button" onClick={() => {
      if (north) delete query.current.filter;
      else query.current.filter = { kind: 'condition', field: 'region', operator: 'equal', values: ['north'] };
      setNorth(!north);
    }}>Change query</button>
    <button type="button" onClick={() => handle.current?.scrollToRow(Math.floor(source.length / 2))}>Middle row</button>
    <button type="button" onClick={() => handle.current?.scrollToRow(source.length - 1)}>Last row</button>
    {pending && <p role="status">Loading groups</p>}
    {error !== undefined && <p role="alert">Unable to read server rows <button type="button" onClick={retry}>Retry server rows</button></p>}
    <Grid label="Server accounts" source={source} columns={columns} getRowId={id} height={276} handle={handle} />
  </main>;
}
