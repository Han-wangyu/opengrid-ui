import React, { useRef, useState } from 'react';
import { ProGrid } from '@opengrid-ui/arco';
import type { ProColumn } from '@opengrid-ui/pro';

const names = { repeated: () => 'Repeated account', other: () => 'Other account' };
interface RecordRow {
  id: number;
  amount: number;
  name(): string;
}

const columns: ProColumn<RecordRow>[] = [
  { id: 'id', title: 'ID', sortable: true },
  { id: 'name', title: 'Name', query: true, value: row => row.name() },
  { id: 'amount', title: 'Amount', valueType: 'digit', sortable: true },
];

function makeRows(count: number): RecordRow[] {
  const amounts = Int32Array.from({ length: count }, (_, index) => index);
  let seed = 1223;
  for (let index = count - 1; index > 1; index--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const other = 1 + seed % index;
    [amounts[index], amounts[other]] = [amounts[other]!, amounts[index]!];
  }
  return Array.from(amounts, (amount, index) => ({
    id: index + 1, amount, name: amount % 2 ? names.repeated : names.other,
  }));
}

export function LocalWorkerFixture({ count }: { count: number }) {
  const [rows, setRows] = useState(() => makeRows(count));
  const [mounted, setMounted] = useState(true);
  const [remote, setRemote] = useState(false);
  const first = useRef(rows[0]!);
  return <>
    <button type="button" onClick={() => { first.current.amount = -7; }}>Change first amount</button>
    <button type="button" onClick={() => {
      const replacement = { ...first.current, amount: -42 };
      first.current = replacement;
      setRows(current => [replacement, ...current.slice(1)]);
    }}>Replace first record</button>
    <button type="button" onClick={() => setRemote(true)}>Use remote records</button>
    <button type="button" onClick={() => setMounted(false)}>Unmount local grid</button>
    {mounted && <ProGrid<RecordRow> rows={rows} columns={columns} rowHeight={30} getRowId={row => row.id}
      {...(remote && { request: async () => ({ rows: [{ id: 1, amount: 42, name: () => 'Remote record' }], total: 1 }) })}
      label="Local records" gridLocale="en-US" />}
  </>;
}
