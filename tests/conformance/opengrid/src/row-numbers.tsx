import { useEffect, useRef } from 'react';
import { createGrid, type CompatGridApi } from '@opengrid-ui/compat';
// @ts-expect-error shared framework-free fixture, no type declarations
import {
  rowNumbersColumns,
  rowNumbersRows,
  rowNumbersPinnedTopRows,
  rowNumbersPinnedBottomRows,
  rowNumbersWideRows,
  rowNumbersOptions,
  rowNumbersValueGetter,
  rowNumbersValueFormatter,
  rowNumbersGroupedColumns,
} from '../../shared/dataset.mjs';

interface RowNumbersWindow extends Window {
  __rowNumbersReady?: boolean;
  __toggleApi?: CompatGridApi;
}

export function RowNumbersScenario() {
  const basicRef = useRef<HTMLDivElement>(null);
  const optionsRef = useRef<HTMLDivElement>(null);
  const wideRef = useRef<HTMLDivElement>(null);
  const callbackRef = useRef<HTMLDivElement>(null);
  const groupedRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const columnDefs = rowNumbersColumns.map((column: { field: string; headerName: string; width: number }) => ({
      field: column.field,
      headerName: column.headerName,
      width: column.width,
    }));
    const apis: CompatGridApi[] = [
      createGrid(basicRef.current!, {
        columnDefs,
        rowData: rowNumbersRows,
        pinnedTopRowData: rowNumbersPinnedTopRows,
        pinnedBottomRowData: rowNumbersPinnedBottomRows,
        rowNumbers: true,
      }),
      createGrid(optionsRef.current!, {
        columnDefs,
        rowData: rowNumbersRows,
        rowNumbers: rowNumbersOptions,
      }),
      createGrid(wideRef.current!, {
        columnDefs,
        rowData: rowNumbersWideRows,
        rowNumbers: true,
      }),
      createGrid(callbackRef.current!, {
        columnDefs,
        rowData: rowNumbersRows,
        rowNumbers: {
          valueGetter: rowNumbersValueGetter,
          valueFormatter: rowNumbersValueFormatter,
        },
      }),
      createGrid(groupedRef.current!, {
        columnDefs: rowNumbersGroupedColumns,
        rowData: rowNumbersRows,
        rowNumbers: true,
      }),
    ];
    (window as RowNumbersWindow).__toggleApi = createGrid(toggleRef.current!, {
      columnDefs,
      rowData: rowNumbersRows,
      rowNumbers: { resizable: true },
    });
    (window as RowNumbersWindow).__rowNumbersReady = true;
    return () => {
      apis.forEach(api => api.destroy?.());
      (window as RowNumbersWindow).__toggleApi?.destroy?.();
      delete (window as RowNumbersWindow).__toggleApi;
      delete (window as RowNumbersWindow).__rowNumbersReady;
    };
  }, []);

  return (
    <section data-og-scenario="row-numbers">
      <div id="grid-basic" ref={basicRef} style={{ height: 240, width: '100%' }} />
      <div id="grid-options" ref={optionsRef} style={{ height: 240, width: '100%' }} />
      <div id="grid-wide" ref={wideRef} style={{ height: 240, width: '100%' }} />
      <div id="grid-callback" ref={callbackRef} style={{ height: 240, width: '100%' }} />
      <div id="grid-grouped" ref={groupedRef} style={{ height: 240, width: '100%' }} />
      <div id="grid-toggle" ref={toggleRef} style={{ height: 240, width: '100%' }} />
    </section>
  );
}
