import { useEffect, useRef } from 'react';
import { createGrid, type CompatGridApi } from '@opengrid-ui/compat';
// @ts-expect-error shared framework-free fixture, no type declarations
import {
  batchRows,
  batchPinnedTopRows,
  batchPinnedBottomRows,
  batchColumns,
  batchEventTypes,
  normalizeBatchEvent,
} from '../../shared/dataset.mjs';

interface BatchWindow extends Window {
  __api?: CompatGridApi;
  __optionApi?: CompatGridApi;
  __events?: Record<string, unknown>[];
  __optionEvents?: Record<string, unknown>[];
  __resetEvents?: () => void;
  __rows?: unknown;
  __pinnedTopRows?: unknown;
  __pinnedBottomRows?: unknown;
  __batchReady?: boolean;
}

export function BatchEditScenario() {
  const hostRef = useRef<HTMLDivElement>(null);
  const optionsHostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const w = window as BatchWindow;
    w.__events = [];
    w.__resetEvents = () => { w.__events = []; };
    w.__optionEvents = [];
    w.__rows = batchRows;
    w.__pinnedTopRows = batchPinnedTopRows;
    w.__pinnedBottomRows = batchPinnedBottomRows;

    const base = {
      columnDefs: batchColumns,
      getRowId: (params: { data: { id: string } }) => params.data.id,
      defaultColDef: { editable: true },
      undoRedoCellEditing: true,
      undoRedoCellEditingLimit: 20,
    };

    const api = createGrid(host, {
      ...base,
      rowData: batchRows,
      pinnedTopRowData: batchPinnedTopRows,
      pinnedBottomRowData: batchPinnedBottomRows,
    });
    for (const type of batchEventTypes) {
      api.addEventListener(type, (event: unknown) =>
        w.__events!.push(normalizeBatchEvent(event) as Record<string, unknown>));
    }
    w.__api = api;

    const optionsHost = optionsHostRef.current;
    if (optionsHost) {
      w.__optionApi = createGrid(optionsHost, {
        columnDefs: [{ colId: 'name', field: 'name' }],
        rowData: [{ id: 'x', name: 'Temp' }],
        getRowId: (params: { data: { id: string } }) => params.data.id,
        defaultColDef: { editable: true },
        onBatchEditingStarted: (event: unknown) =>
          w.__optionEvents!.push(normalizeBatchEvent(event) as Record<string, unknown>),
        onBatchEditingStopped: (event: unknown) =>
          w.__optionEvents!.push(normalizeBatchEvent(event) as Record<string, unknown>),
      });
    }
    w.__batchReady = true;

    return () => {
      api.destroy?.();
      w.__optionApi?.destroy?.();
      delete w.__api;
      delete w.__optionApi;
      delete w.__events;
      delete w.__optionEvents;
      delete w.__resetEvents;
      delete w.__rows;
      delete w.__pinnedTopRows;
      delete w.__pinnedBottomRows;
      delete w.__batchReady;
    };
  }, []);

  return (
    <section data-og-scenario="batch-edit">
      <div id="grid" ref={hostRef} style={{ height: 320, width: '100%' }} />
      <div id="grid-options" ref={optionsHostRef} style={{ height: 160, width: '100%' }} />
    </section>
  );
}
