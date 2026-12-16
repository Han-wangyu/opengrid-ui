import type { CompatGridApi, CompatGridOptions } from '@opengrid-ui/compat';

// Packed-matrix smoke fixture for the AG Grid-compatible entry point. This
// module is copied into every host including React 17, so it must never
// statically import the default package entry: that would pull
// react-dom/client into the React 17 bundle. Each host entry passes the
// createGrid matching its React version explicitly.
export type CompatCreateGrid = (element: HTMLElement, options: CompatGridOptions) => CompatGridApi;

export const compatOptions: CompatGridOptions = {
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
};

export function mountCompatFixture(container: HTMLElement, createGrid: CompatCreateGrid): CompatGridApi {
  return createGrid(container, compatOptions);
}

// The host must live outside #root: a React root owns its container DOM and
// removes foreign children on commit. Stacking against sibling grids is handled
// in product CSS (.og-theme:has(.og-pro-settings[open])), not by inline styles
// here, so the fixture exercises the same arbitration real pages get.
export function attachCompatHost(): HTMLElement {
  const host = document.createElement('section');
  host.setAttribute('data-og-compat', '');
  document.body.append(host);
  return host;
}
