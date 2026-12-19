import { useEffect, useRef } from 'react';
import { createGrid, type CompatGridApi } from '@opengrid-ui/compat';
// @ts-expect-error shared framework-free fixture, no type declarations
import {
  richSelectRows,
  richSelectColumns,
  richCityValues,
  richCountryValues,
  richTagValues,
  richEventTypes,
  normalizeRichEvent,
} from '../../shared/dataset.mjs';

interface RichWindow extends Window {
  __api?: CompatGridApi;
  __events?: Record<string, unknown>[];
  __resetEvents?: () => void;
  __valuesCalls?: Record<string, unknown>[];
  __asyncCalls?: { scalars: Record<string, unknown>; keys: string[]; at: number }[];
  __degradedCalls?: { keys: string[]; at: number }[];
  __rejectCalls?: { scalars: Record<string, unknown>; at: number }[];
  __throwCalls?: { at: number }[];
  __nullAsyncCalls?: { at: number }[];
  __throwDegradedCalls?: number;
  __edgeCalls?: Record<string, number>;
  __richReady?: boolean;
}

export function RichSelectScenario() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const w = window as RichWindow;
    w.__events = [];
    w.__resetEvents = () => { w.__events = []; };
    w.__valuesCalls = [];
    w.__asyncCalls = [];
    w.__degradedCalls = [];
    w.__rejectCalls = [];
    w.__throwCalls = [];
    w.__nullAsyncCalls = [];
    w.__throwDegradedCalls = 0;
    w.__edgeCalls = {};

    // Mirror the reference fixture: wrap only the callback-driven city column
    // so the value-callback dialect stays observable without touching the
    // shared dataset the two grids import.
    const columnDefs = richSelectColumns.map((col: { colId: string; cellEditorParams?: Record<string, unknown> }) => {
      if (col.colId !== 'city') return col;
      return {
        ...col,
        cellEditorParams: {
          ...col.cellEditorParams,
          values: (params: Record<string, unknown>) => {
            w.__valuesCalls!.push(params);
            return richCityValues(params);
          },
        },
      };
    });

    // Async (filterListAsync) probe column, identical in shape to the
    // reference fixture: every call's scalar params and key list are recorded
    // so search-text dialect and call cadence stay differentially observable.
    columnDefs.push({
      colId: 'asyncCountry', field: 'asyncCountry', headerName: 'Async', width: 170,
      cellEditor: 'agRichSelectCellEditor',
      cellEditorParams: {
        allowTyping: true,
        filterListAsync: true,
        cellHeight: 30,
        valueListMaxHeight: 180,
        values: (params: Record<string, unknown>) => {
          const scalars: Record<string, unknown> = {};
          for (const key of Object.keys(params)) {
            const v = params[key];
            if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) scalars[key] = v;
          }
          w.__asyncCalls!.push({ scalars, keys: Object.keys(params).sort(), at: Date.now() });
          return new Promise(resolve => {
            setTimeout(() => {
              const q = String(params.search ?? '').trim().toLowerCase();
              const list = q
                ? richCountryValues.filter((v: string) => v.toLowerCase().includes(q))
                : richCountryValues;
              resolve(list);
            }, 25);
          });
        },
      },
    });

    // Misconfiguration probe mirroring the reference: filterListAsync without
    // allowTyping degrades to a one-shot synchronous values source, so the
    // callback runs on open and keystroke type-ahead stays local.
    columnDefs.push({
      colId: 'degradedTag', field: 'tag', headerName: 'Tag (degraded)', width: 180,
      cellEditor: 'agRichSelectCellEditor',
      cellEditorParams: {
        filterListAsync: true,
        cellHeight: 30,
        valueListMaxHeight: 120,
        values: (params: Record<string, unknown>) => {
          w.__degradedCalls!.push({ keys: Object.keys(params).sort(), at: Date.now() });
          return richTagValues;
        },
      },
    });

    // Rejecting async source, identical contract to the reference fixture:
    // a failed search must surface the No matches state.
    columnDefs.push({
      colId: 'rejectCountry', field: 'asyncCountry', headerName: 'Reject', width: 150,
      cellEditor: 'agRichSelectCellEditor',
      cellEditorParams: {
        allowTyping: true,
        filterListAsync: true,
        cellHeight: 30,
        valueListMaxHeight: 180,
        values: (params: Record<string, unknown>) => {
          const scalars: Record<string, unknown> = {};
          for (const key of Object.keys(params)) {
            const v = params[key];
            if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) scalars[key] = v;
          }
          w.__rejectCalls!.push({ scalars, at: Date.now() });
          return new Promise((_, reject) => {
            setTimeout(() => reject(new Error('forced probe failure')), 25);
          });
        },
      },
    });

    // Synchronously throwing async source, identical in shape to the
    // reference fixture: the throw must be caught and mapped to the No
    // matches state rather than escape as an uncaught exception.
    columnDefs.push({
      colId: 'throwingCountry', field: 'asyncCountry', headerName: 'Throw', width: 150,
      cellEditor: 'agRichSelectCellEditor',
      cellEditorParams: {
        allowTyping: true,
        filterListAsync: true,
        cellHeight: 30,
        valueListMaxHeight: 180,
        values: () => {
          w.__throwCalls!.push({ at: Date.now() });
          throw new Error('sync probe throw');
        },
      },
    });

    // Full-async source whose resolved list contains a null option, bound to
    // the tag field (r4 missing, r5 explicitly null). After a search resolves,
    // a nullish opened value keeps the first-row highlight on both grids.
    columnDefs.push({
      colId: 'asyncNullTag', field: 'tag', headerName: 'Async null', width: 160,
      cellEditor: 'agRichSelectCellEditor',
      cellEditorParams: {
        allowTyping: true,
        filterListAsync: true,
        cellHeight: 30,
        valueListMaxHeight: 120,
        values: () => {
          w.__nullAsyncCalls!.push({ at: Date.now() });
          return new Promise(resolve => {
            setTimeout(() => resolve(richTagValues), 25);
          });
        },
      },
    });

    // Degraded one-shot source that throws synchronously at open. The
    // reference aborts editor construction (no popup, no started event);
    // __throwDegradedCalls keeps the single-invocation contract observable.
    columnDefs.push({
      colId: 'throwingDegradedTag', field: 'tag', headerName: 'Throw degraded', width: 170,
      cellEditor: 'agRichSelectCellEditor',
      cellEditorParams: {
        filterListAsync: true,
        cellHeight: 30,
        valueListMaxHeight: 120,
        values: () => {
          w.__throwDegradedCalls = (w.__throwDegradedCalls ?? 0) + 1;
          throw new Error('degraded sync throw');
        },
      },
    });

    // Edge-shape one-shot and async sources; the shared __edgeCalls counter
    // pins the exactly-one-source-call contract for every branch below.
    const countEdge = (colId: string) => {
      const counters = w.__edgeCalls!;
      counters[colId] = (counters[colId] ?? 0) + 1;
    };

    // One-shot source returning a resolved promise: the preflight carries the
    // promise instead of invoking the source again on editor mount.
    columnDefs.push({
      colId: 'promiseResolveTag', field: 'tag', headerName: 'Promise', width: 150,
      cellEditor: 'agRichSelectCellEditor',
      cellEditorParams: {
        filterListAsync: true,
        cellHeight: 30,
        valueListMaxHeight: 120,
        values: () => {
          countEdge('promiseResolveTag');
          return Promise.resolve(richTagValues);
        },
      },
    });

    // One-shot source returning a rejected promise: opens an empty picker with
    // no unhandled rejection leaking to the window.
    columnDefs.push({
      colId: 'promiseRejectTag', field: 'tag', headerName: 'Promise reject', width: 170,
      cellEditor: 'agRichSelectCellEditor',
      cellEditorParams: {
        filterListAsync: true,
        cellHeight: 30,
        valueListMaxHeight: 120,
        values: () => {
          countEdge('promiseRejectTag');
          return Promise.reject(new Error('edge promise reject'));
        },
      },
    });

    // Nullish one-shot result: both grids mount an empty picker, one call.
    columnDefs.push({
      colId: 'nullishDegradedTag', field: 'tag', headerName: 'Nullish', width: 140,
      cellEditor: 'agRichSelectCellEditor',
      cellEditorParams: {
        filterListAsync: true,
        cellHeight: 30,
        valueListMaxHeight: 120,
        values: () => {
          countEdge('nullishDegradedTag');
          return null;
        },
      },
    });

    // Primitive one-shot result: the reference construction aborts; the
    // OpenGrid preflight refuses the open with the same observable contract.
    columnDefs.push({
      colId: 'primitiveDegradedTag', field: 'tag', headerName: 'Primitive', width: 150,
      cellEditor: 'agRichSelectCellEditor',
      cellEditorParams: {
        filterListAsync: true,
        cellHeight: 30,
        valueListMaxHeight: 120,
        values: () => {
          countEdge('primitiveDegradedTag');
          return 42;
        },
      },
    });

    // Full-async search resolving null: the picker stays idle (hidden empty
    // presentation, no status text) rather than crashing on a non-array list.
    columnDefs.push({
      colId: 'asyncNullishTag', field: 'tag', headerName: 'Async nullish', width: 160,
      cellEditor: 'agRichSelectCellEditor',
      cellEditorParams: {
        allowTyping: true,
        filterListAsync: true,
        cellHeight: 30,
        valueListMaxHeight: 120,
        values: () => {
          countEdge('asyncNullishTag');
          return Promise.resolve(null);
        },
      },
    });

    // Delayed one-shot promises: while pending both grids show Loading... in
    // an empty presentation container; resolve flips to the option list and
    // reject settles back to a hidden empty container.
    columnDefs.push({
      colId: 'slowPromiseTag', field: 'tag', headerName: 'Slow promise', width: 160,
      cellEditor: 'agRichSelectCellEditor',
      cellEditorParams: {
        filterListAsync: true,
        cellHeight: 30,
        valueListMaxHeight: 120,
        values: () => {
          countEdge('slowPromiseTag');
          return new Promise(resolve =>
            setTimeout(() => resolve(['SlowA', 'SlowB']), 80));
        },
      },
    });

    columnDefs.push({
      colId: 'slowRejectTag', field: 'tag', headerName: 'Slow reject', width: 160,
      cellEditor: 'agRichSelectCellEditor',
      cellEditorParams: {
        filterListAsync: true,
        cellHeight: 30,
        valueListMaxHeight: 120,
        values: () => {
          countEdge('slowRejectTag');
          return new Promise((_, reject) =>
            setTimeout(() => reject(new Error('slow edge reject')), 80));
        },
      },
    });

    const api = createGrid(host, {
      columnDefs,
      rowData: richSelectRows.map((row: Record<string, unknown>) => ({ ...row, asyncCountry: row.country })),
      getRowId: (params: { data: { id: string } }) => params.data.id,
      defaultColDef: { editable: true },
    });
    for (const type of richEventTypes) {
      api.addEventListener(type, (event: unknown) =>
        w.__events!.push(normalizeRichEvent(event) as Record<string, unknown>));
    }
    w.__api = api;
    w.__richReady = true;

    return () => {
      api.destroy?.();
      delete w.__api;
      delete w.__events;
      delete w.__resetEvents;
      delete w.__valuesCalls;
      delete w.__asyncCalls;
      delete w.__degradedCalls;
      delete w.__rejectCalls;
      delete w.__throwCalls;
      delete w.__nullAsyncCalls;
      delete w.__throwDegradedCalls;
      delete w.__edgeCalls;
      delete w.__richReady;
    };
  }, []);

  return (
    <section data-og-scenario="rich-select">
      <div id="grid" ref={hostRef} style={{ height: 360, width: '100%' }} />
    </section>
  );
}
