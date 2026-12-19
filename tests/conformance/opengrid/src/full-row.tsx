import { useEffect, useRef } from 'react';
import { createGrid, type CompatGridApi } from '@opengrid-ui/compat';
// @ts-expect-error shared framework-free fixture, no type declarations
import {
  batchRows,
  batchPinnedTopRows,
  batchPinnedBottomRows,
  batchColumns,
  normalizeBatchEvent,
} from '../../shared/dataset.mjs';

interface FullRowWindow extends Window {
  __api?: CompatGridApi;
  __events?: Record<string, unknown>[];
  __resetEvents?: () => void;
  __rows?: unknown;
  __pinnedTopRows?: unknown;
  __pinnedBottomRows?: unknown;
  __fullRowReady?: boolean;
}

const fullRowEventTypes = [
  'rowEditingStarted',
  'rowEditingStopped',
  'cellEditingStarted',
  'cellEditingStopped',
  'cellValueChanged',
  'rowValueChanged',
];

export function FullRowScenario() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const w = window as FullRowWindow;
    w.__events = [];
    w.__resetEvents = () => { w.__events = []; };
    w.__rows = batchRows;
    w.__pinnedTopRows = batchPinnedTopRows;
    w.__pinnedBottomRows = batchPinnedBottomRows;

    const api = createGrid(host, {
      columnDefs: batchColumns,
      getRowId: (params: { data: { id: string } }) => params.data.id,
      defaultColDef: { editable: true },
      editType: 'fullRow',
      rowData: batchRows,
      pinnedTopRowData: batchPinnedTopRows,
      pinnedBottomRowData: batchPinnedBottomRows,
    });
    for (const type of fullRowEventTypes) {
      api.addEventListener(type, (event: unknown) =>
        w.__events!.push(normalizeBatchEvent(event) as Record<string, unknown>));
    }
    w.__api = api;
    w.__fullRowReady = true;

    return () => {
      api.destroy?.();
      delete w.__api;
      delete w.__events;
      delete w.__resetEvents;
      delete w.__rows;
      delete w.__pinnedTopRows;
      delete w.__pinnedBottomRows;
      delete w.__fullRowReady;
    };
  }, []);

  return (
    <section data-og-scenario="full-row">
      <div id="grid" ref={hostRef} style={{ height: 320, width: '100%' }} />
    </section>
  );
}
