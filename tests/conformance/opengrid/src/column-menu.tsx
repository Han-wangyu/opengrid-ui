import { useEffect, useRef } from 'react';
import { createGrid, type CompatGridApi } from '@opengrid-ui/compat';

interface MenuTrace {
  source: string;
  colId: string | null;
  defaultItems: string[];
}

interface MainMenuTrace {
  colId: string | null;
  defaultItems: string[];
}

interface PostProcessTrace {
  type: string;
  column: string | null;
  hasEvent: boolean;
  keys: string[];
  connected: boolean;
  sourceKind: string;
  sourceColId: string | null;
  mouseEventKey: boolean;
  mouseEvent: string;
}

function postSourceKind(source: HTMLElement | null): string {
  if (source === document.body) return 'body';
  if (!(source instanceof HTMLElement)) return String(source);
  const cls = typeof source.className === 'string' ? source.className : '';
  if (/header(?:-cell)?-menu-button/.test(cls)) return 'menuButton';
  if (source.closest('[role="columnheader"]')) return 'header';
  return source.tagName.toLowerCase();
}

function postSourceColId(source: HTMLElement | null): string | null {
  if (!(source instanceof HTMLElement)) return null;
  const holder = source.closest('[col-id], [data-og-col-id]');
  return holder?.getAttribute('col-id') ?? holder?.getAttribute('data-og-col-id') ?? null;
}

interface MenuEventTrace {
  type: string;
  visible: boolean;
  switchingTab: boolean;
  key: string | null;
}

interface ColumnMenuWindow extends Window {
  __api?: CompatGridApi;
  __events?: MenuEventTrace[];
  __popupOrder?: string[];
  __resetEvents?: () => void;
  __menuCalls?: MenuTrace[];
  __mainMenuCalls?: MainMenuTrace[];
  __postProcessCalls?: PostProcessTrace[];
  __everythingSources?: string[];
  __columnMenuReady?: boolean;
  __showSuppressedChooser?: () => CompatGridApi;
  __showFlatChooser?: () => CompatGridApi;
  __createDeferredGrid?: (rows?: Record<string, unknown>[]) => {
    sources: string[];
    setOption(key: string, value: unknown): void;
    snapshot(): { state: string[]; headers: string[] };
    destroy(): void;
  };
}

const rowData = [
  { id: 'r1', name: 'Ada', city: 'London', score: 10, rank: 1 },
  { id: 'r2', name: 'Bob', city: 'Paris', score: 8, rank: 2 },
  { id: 'r3', name: 'Cyd', city: 'London', score: 5, rank: 3 },
  { id: 'r4', name: 'Dan', city: 'Rome', score: 3, rank: 4 },
];

const columnDefs = [
  { field: 'id', suppressHeaderMenuButton: true },
  { field: 'name' },
  { field: 'city' },
  {
    headerName: 'Metrics',
    children: [
      { field: 'score', sortable: true },
      { field: 'rank' },
    ],
  },
];

export function ColumnMenuScenario() {
  const hostRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    const popupParent = popupRef.current;
    if (!host || !popupParent) return;
    const w = window as ColumnMenuWindow;
    w.__events = [];
    w.__popupOrder = [];
    w.__menuCalls = [];
    w.__mainMenuCalls = [];
    w.__postProcessCalls = [];
    w.__everythingSources = [];
    w.__resetEvents = () => {
      w.__events = [];
      w.__popupOrder = [];
    };

    const api = createGrid(host, {
      columnDefs,
      rowData,
      popupParent,
      getRowId: (params: { data: { id: string } }) => params.data.id,
      onColumnEverythingChanged: event => w.__everythingSources!.push(String(event.source)),
      defaultColDef: { sortable: true, resizable: true },
      getColumnMenuItems: (params) => {
        w.__menuCalls!.push({
          source: params.source,
          colId: params.column ? (params.column as { getId(): string }).getId() : null,
          defaultItems: [...params.defaultItems],
        });
        return params.defaultItems;
      },
      getMainMenuItems: (params) => {
        w.__mainMenuCalls!.push({
          colId: params.column ? (params.column as { getId(): string }).getId() : null,
          defaultItems: [...params.defaultItems],
        });
        return params.defaultItems;
      },
      postProcessPopup: (params) => {
        w.__postProcessCalls!.push({
          type: params.type,
          column: params.column ? (params.column as { getId(): string }).getId() : null,
          hasEvent: Boolean(params.mouseEvent),
          keys: Object.keys(params).sort(),
          connected: params.ePopup?.isConnected === true,
          sourceKind: postSourceKind(params.eventSource),
          sourceColId: postSourceColId(params.eventSource),
          mouseEventKey: Object.prototype.hasOwnProperty.call(params, 'mouseEvent'),
          mouseEvent: params.mouseEvent == null ? String(params.mouseEvent) : params.mouseEvent.type,
        });
        w.__popupOrder!.push(`post:${params.type}`);
      },
      onColumnMenuVisibleChanged: (event) => {
        w.__events!.push({
          type: String(event.type ?? 'columnMenuVisibleChanged'),
          visible: event.visible === true,
          switchingTab: event.switchingTab === true,
          key: event.key != null ? String(event.key) : null,
        });
        w.__popupOrder!.push(`visible:${String(event.key ?? '')}:${event.visible === true}`);
      },
    });
    w.__api = api;
    w.__columnMenuReady = true;
    w.__showSuppressedChooser = () => {
      const holder = document.createElement('div');
      holder.style.height = '240px';
      document.body.appendChild(holder);
      const suppressedApi = createGrid(holder, {
        rowData: [{ a: 1, b: 2 }],
        columnDefs: [{ headerName: 'Metrics', children: [{ field: 'a' }, { field: 'b' }] }],
      });
      suppressedApi.showColumnChooser({
        suppressColumnExpandAll: true,
        suppressColumnSelectAll: true,
        suppressColumnFilter: true,
      });
      return suppressedApi;
    };
    w.__showFlatChooser = () => {
      const holder = document.createElement('div');
      holder.style.height = '240px';
      document.body.appendChild(holder);
      const flatApi = createGrid(holder, {
        rowData: [{ a: 1, b: 2 }],
        columnDefs: [{ field: 'a' }, { field: 'b' }],
      });
      flatApi.showColumnChooser();
      return flatApi;
    };

    w.__createDeferredGrid = (rows = []) => {
      const holder = document.createElement('div');
      holder.style.height = '200px';
      document.body.appendChild(holder);
      const sources: string[] = [];
      const deferredApi = createGrid(holder, {
        rowData: rows,
        onColumnEverythingChanged: event => sources.push(String(event.source)),
      });
      return {
        sources,
        setOption: (key, value) => deferredApi.setGridOption(key as 'columnDefs', value as never),
        snapshot: () => ({
          state: deferredApi.getColumnState().map(row => row.colId),
          headers: [...holder.querySelectorAll('[role="columnheader"]')]
            .map(element => (element.textContent || '').replace(/[☰▾▸]/g, '').trim()),
        }),
        destroy: () => { deferredApi.destroy?.(); holder.remove(); },
      };
    };

    return () => {
      api.destroy?.();
      delete w.__api;
      delete w.__events;
      delete w.__resetEvents;
      delete w.__menuCalls;
      delete w.__mainMenuCalls;
      delete w.__postProcessCalls;
      delete w.__columnMenuReady;
      delete w.__showSuppressedChooser;
      delete w.__showFlatChooser;
      delete w.__createDeferredGrid;
    };
  }, []);

  return (
    <section data-og-scenario="column-menu">
      <div id="grid" ref={hostRef} style={{ height: 360, width: '100%' }} />
      <div
        id="popup-parent"
        ref={popupRef}
        style={{
          position: 'absolute', top: 400, left: 40, width: 500, height: 200,
          border: '1px dashed #888',
        }}
      />
    </section>
  );
}
