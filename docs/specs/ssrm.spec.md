# Server-side row model

Use `useServerTree` to expand server groups in a virtual Core grid. An expanded group inserts its children beneath the parent. Each block request includes the active server query and the viewport columns.

```tsx
import { Grid } from '@opengrid-ui/core';
import type { GridColumn } from '@opengrid-ui/core';
import { useServerTree } from '@opengrid-ui/plugin-pivot';
import type { BlockRequest, BlockResult, ServerQuery } from '@opengrid-ui/plugin-pivot';
import '@opengrid-ui/core/styles.css';

type Account = { id: string; name: string; amount?: number; group?: string };
const id = (account: Account) => account.id;
const group = (account: Account) => account.group;
const query: ServerQuery = { groups: ['region', 'segment'] };
const columns: GridColumn<Account>[] = [
  { id: 'name', header: 'Account', value: account => account.name, pin: 'left' },
  { id: 'amount', header: 'Amount', value: account => account.amount, align: 'right' },
];

async function fetchBlock({ signal, ...request }: BlockRequest): Promise<BlockResult<Account>> {
  const response = await fetch('/api/account-blocks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal,
  });
  if (!response.ok) throw new Error('Unable to load accounts');
  return response.json();
}

export function Accounts() {
  const { source, pending, error, retry } = useServerTree({ id, group, fetch: fetchBlock }, query);

  return <>
    {pending && <p role="status">Loading groups…</p>}
    {error !== undefined && <button type="button" onClick={retry}>Retry rows</button>}
    <Grid label="Accounts" source={source} columns={columns} getRowId={id} />
  </>;
}
```

## Request and response

| Field | Meaning |
| --- | --- |
| `groupPath` | Empty at the root. Each key in the path identifies a group in its parent. |
| `range` | Zero-based half-open block bounds in that group. |
| `columns` | IDs of projected grid columns. Include the metadata needed by `id` and `group` for every projection. |
| `query` | The host's `groups`, `sorting` and `filter`. The provider applies them before slicing the result. |
| `signal` | Aborts a request when its query is replaced, its view is released, or every reader leaves the block. |
| `rows`, `total` | Return all rows in the requested range up to the path's total, plus the total row count for that path. |

The `group` accessor returns a stable JSON scalar for a group and `undefined` for a leaf. It receives the parent path as a second argument. Keys are unique among sibling groups, and leaf IDs are unique within their path. Keep row order consistent across blocks and projections for each query.

Both server models validate the total and block length before caching rows or publishing totals. Flat reads can retry a malformed block while reusing successful neighbors. Tree viewports keep their aligned slots and show the affected branch's retry action.

Keep the provider and accessors stable while the result set is current. When the query's JSON changes, the hook starts a fresh view and discards late replies. Each view captures its query and each block request captures its projection. Call `refresh()` to reload the captured query. The model coalesces requests by path, range and projection. `blockSize` defaults to 100 and `maxBlocks` defaults to 32 settled cache entries. The current viewport keeps its own block references so loaded siblings can stay visible during layout changes even with a small cache.

Expanding a group with an unknown total reserves one position until its first block arrives. Empty results remove that position. Collapsing a group hides its descendants, and reopening restores remembered nested expansion. Group controls announce expansion and loading, and offer a retry on the affected row. A failed block waits for a retry while successful siblings stay visible.

Core supplies an abort signal for each tree viewport read. A scroll or fold releases blocks that leave the viewport and cancels pending requests once their last reader leaves. Overlapping viewports and direct readers share in-flight blocks. Cancelled reads can return empty slots promptly, even when the provider ignores cancellation and responds later. Completed blocks remain available for normal cache reuse.

For imperative integration, `createServerTree(options, query)` exposes `getSnapshot`, `subscribe`, `setQuery`, `retry`, `refresh` and `dispose`. Applying a query again refreshes its blocks.

## Flat server rows

`createServerRows(options)` serves callers that manage group navigation themselves. Pass a row count and optional group path to `source(length, groupPath)`. Reads are clipped to that source length and either return an entire requested window or reject. Pass a new source with the latest length when `onTotal` reports that the server's result has changed. A new read reuses valid cached blocks and fetches any missing blocks again.

Flat viewport reads and direct reads with a signal release blocks on cancellation. Overlapping readers share pending blocks until the last reader leaves. Late replies from abandoned blocks leave the cache and reported totals alone. Call `invalidate(query)` to expire previous sources and capture a new query.
