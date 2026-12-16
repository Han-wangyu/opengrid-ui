import { useMemo, useRef, useState } from 'react';
import { Grid } from '@opengrid-ui/core';
import type { GridColumn, GridHandle, SortColumn } from '@opengrid-ui/core';
import { createServerRows } from '@opengrid-ui/plugin-pivot';
import type { BlockRequest, BlockResult } from '@opengrid-ui/plugin-pivot';
import { fetchSsrmBlock } from './wire';
import type { SsrmRow } from './wire';

const DATASET_SIZE = 1000;
const BLOCK_SIZE = 100;

const columns: GridColumn<SsrmRow>[] = [
  { id: 'id', header: 'ID', width: 90, sortable: true, value: row => row.id },
  { id: 'region', header: 'Region', width: 130, sortable: true, value: row => row.region },
  { id: 'channel', header: 'Channel', width: 130, value: row => row.channel },
  { id: 'product', header: 'Product', width: 150, value: row => row.product },
  { id: 'revenue', header: 'Revenue', width: 120, align: 'right', value: row => row.revenue },
  { id: 'rating', header: 'Rating', width: 100, align: 'right', value: row => row.rating },
];

export function SsrmScenario({ session }: { session: string }) {
  const handle = useRef<GridHandle<SsrmRow>>(null);
  const [sorting, setSorting] = useState<readonly SortColumn[]>([]);
  const [revision, setRevision] = useState(0);
  const provider = useMemo(() => createServerRows<SsrmRow>({
    id: row => String(row.id),
    blockSize: BLOCK_SIZE,
    fetch: (request: BlockRequest): Promise<BlockResult<SsrmRow>> =>
      fetchSsrmBlock(session, request),
  }), [session]);
  const source = useMemo(() => provider.source(DATASET_SIZE), [provider, revision]);

  return <section data-og-scenario="ssrm">
    <button type="button" data-og-action="scroll-bottom"
      onClick={() => handle.current?.scrollToRow(DATASET_SIZE - 1)}>Scroll to bottom</button>
    <Grid label="SSRM conformance" source={source} columns={columns}
      getRowId={row => String(row.id)} height={300} rowHeight={40} handle={handle}
      sorting={sorting} onSortChange={next => {
        provider.invalidate({ sorting: next });
        setSorting(next);
        setRevision(value => value + 1);
      }} />
  </section>;
}
