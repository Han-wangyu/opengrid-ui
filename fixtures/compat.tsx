import { createGrid, type CompatGridApi } from '@opengrid-ui/compat';

// Packed-matrix smoke fixture for the AG Grid-compatible entry point. Mounted
// from the React 18/19 host entries; the React 17 runtime path lives in
// packages/compat/src/react/mount.ts and is covered by unit-level contracts.
export function mountCompatFixture(container: HTMLElement): CompatGridApi {
  return createGrid(container, {
    rowData: [
      { id: 'r1', name: 'Ada', team: 'Engine' },
      { id: 'r2', name: 'Grace', team: 'Research' },
    ],
    columnDefs: [
      { colId: 'id', field: 'id', headerName: 'ID', width: 120 },
      { field: 'name', headerName: 'Name', sortable: true },
      { headerName: 'Team', children: [{ field: 'team', pinned: true }] },
    ],
    getRowId: ({ data }) => String(data?.id),
    rowHeight: 36,
    pinnedTopRowData: [{ id: 'top', name: 'Pinned', team: '—' }],
  });
}
