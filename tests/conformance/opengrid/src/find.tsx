import { useEffect, useRef } from 'react';
import { createGrid, type CompatGridApi } from '@opengrid-ui/compat';
// @ts-expect-error shared framework-free fixture, no type declarations
import { findRows, findColumns, findPinnedTopRows, findPinnedBottomRows, findNoteText, findNoPinnedColumns } from '../../shared/dataset.mjs';

interface FindWindow extends Window {
  __findApi?: CompatGridApi;
  __findApiNoPinned?: CompatGridApi;
}

export function FindScenario() {
  const hostRef = useRef<HTMLDivElement>(null);
  const noPinnedHostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const api = createGrid(host, {
      columnDefs: findColumns.map((column: { field: string; headerName: string; width: number }) => ({
        field: column.field,
        headerName: column.headerName,
        width: column.width,
        getFindText: column.field === 'note' ? findNoteText : undefined,
      })),
      rowData: findRows,
      pinnedTopRowData: findPinnedTopRows,
      pinnedBottomRowData: findPinnedBottomRows,
    });
    (window as FindWindow).__findApi = api;

    // Regression grid with no pinned containers: absent pinned options must
    // share one empty-array identity across renders so presentation-only
    // option writes cannot force a spurious model rebind.
    const noPinnedHost = noPinnedHostRef.current;
    let noPinnedApi: CompatGridApi | undefined;
    if (noPinnedHost) {
      noPinnedApi = createGrid(noPinnedHost, {
        columnDefs: findNoPinnedColumns,
        rowData: findRows,
      });
      (window as FindWindow).__findApiNoPinned = noPinnedApi;
    }
    return () => {
      api.destroy?.();
      noPinnedApi?.destroy?.();
      delete (window as FindWindow).__findApi;
      delete (window as FindWindow).__findApiNoPinned;
    };
  }, []);

  return (
    <section data-og-scenario="find">
      <div ref={hostRef} style={{ height: 420, width: '100%' }} />
      <div ref={noPinnedHostRef} style={{ height: 420, width: '100%' }} />
    </section>
  );
}
