import type { Page } from '@playwright/test';

export interface MatchTrace {
  numInMatch: number;
  numOverall: number;
  rowIndex: number;
  rowPinned: string | null;
  colId: string | null;
  id: string | null;
}

interface ApiLike {
  addEventListener(type: string, listener: (event: Record<string, unknown>) => void): void;
  [method: string]: (...args: unknown[]) => unknown;
}

// One probe, two implementations: the same in-page script drives the v37
// reference UMD build and the OpenGrid compat build, so neither side defines
// the expected values. Every function below is self-contained because
// Playwright serializes it for in-page execution.
export async function collectFindTrace(page: Page) {
  return page.evaluate(async () => {
    type Match = {
      numInMatch: number;
      numOverall: number;
      rowIndex: number;
      rowPinned: string | null;
      colId: string | null;
      id: string | null;
    };
    const api = (window as unknown as { __findApi: ApiLike }).__findApi;

    const waitFor = async (predicate: () => boolean, timeout = 1000): Promise<void> => {
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        if (predicate()) return;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw new Error('find probe waitFor timed out waiting for predicate');
    };
    const settle = (): Promise<void> => new Promise((resolve) => {
      setTimeout(resolve, 150);
    });

    const serializeMatch = (match: unknown): Match | null => {
      if (!match || typeof match !== 'object') return null;
      const m = match as {
        numInMatch: number;
        numOverall: number;
        node: { rowIndex: number; rowPinned?: string | null; data: { id?: string } };
        column?: { colId: string } | null;
      };
      return {
        numInMatch: m.numInMatch,
        numOverall: m.numOverall,
        rowIndex: m.node.rowIndex,
        rowPinned: m.node.rowPinned ?? null,
        colId: m.column?.colId ?? null,
        id: m.node.data?.id ?? null,
      };
    };

    const events: Array<Record<string, unknown>> = [];
    api.addEventListener('findChanged', (event) => {
      events.push({
        type: event.type,
        findSearchValue: (event.findSearchValue as string | undefined) ?? null,
        totalMatches: event.totalMatches,
        activeMatch: serializeMatch(event.activeMatch),
      });
    });

    const trace = {
      initialTotal: api.findGetTotalMatches() as number,
      initialActive: api.findGetActiveMatch() ?? null,
      // v37 queues every findChanged for macrotask delivery and flushes the
      // whole backlog together; the compat bus delivers synchronously. Mid-run
      // counts therefore cannot match, but after a settle both sides have
      // delivered the same ordered payload sequence, which is what gets compared.
      events,
      totals: {} as Record<string, number>,
      nav: { next: [] as Array<Match | null>, previous: [] as Array<Match | null> },
      goTo: null as Match | null,
      outOfRangeKeptActive: false,
      cleared: null as Match | null,
      cell: null as { numMatches: number; parts: unknown } | null,
      caseSensitive: 0,
      updateGridOptions: 0,
      multiUpdateTotal: 0,
      refresh: 0,
      // findGoTo(1) arms an active match before findRefresh so the
      // maintain-active path is exercised instead of an empty-state refresh.
      activeBeforeRefresh: 0,
      activeAfterRefresh: null as number | null,
      // r3.note is 'pal' (contains 'al') but its getFindText returns null: the
      // cell must stay bare on both grids, with zero marks and raw text intact.
      excludedCell: { marks: -1, text: null as string | null },
      // The fixture renders every row (8 short rows in a 420px host), so no
      // virtualization window trims the DOM and mark counts are comparable 1:1.
      marks: { total: 0, active: 0 },
    };

    api.setGridOption('findSearchValue', '  AL  ');
    trace.totals.al = api.findGetTotalMatches() as number;
    api.setGridOption('findSearchValue', 'aa');
    trace.totals.aa = api.findGetTotalMatches() as number;
    api.setGridOption('findSearchValue', '2');
    trace.totals.two = api.findGetTotalMatches() as number;
    api.setGridOption('findSearchValue', 'zzz-no-match');
    trace.totals.none = api.findGetTotalMatches() as number;
    api.setGridOption('findSearchValue', 'al');
    const total = api.findGetTotalMatches() as number;
    await waitFor(() => document.querySelectorAll('.ag-find-match, .og-find-match').length > 0);

    // v37 rows carry row-index and cells col-id (the old cols-container class
    // is gone in v37); OpenGrid carries the data-og-* equivalents. Scoping to
    // the row also skips the header, which has col-id but no row-index. r3 is
    // center row 2; the :not(.ag-row-pinned) guard excludes pinned rows
    // defensively, and OpenGrid pinned rows never carry data-og-row-index.
    const excludedCell = document.querySelector(
      '.ag-row:not(.ag-row-pinned)[row-index="2"] [col-id="note"], [data-og-row-index="2"] [data-og-col-id="note"]',
    );
    trace.excludedCell = {
      marks: excludedCell?.querySelectorAll('.ag-find-match, .og-find-match').length ?? -1,
      text: excludedCell?.textContent ?? null,
    };

    // Full wrap-around in both directions; two extra steps prove the wrap
    // cycle itself is identical, not just the first lap.
    api.findGoTo(1);
    for (let i = 0; i < total + 2; i += 1) {
      api.findNext();
      trace.nav.next.push(serializeMatch(api.findGetActiveMatch()));
    }
    for (let i = 0; i < total + 2; i += 1) {
      api.findPrevious();
      trace.nav.previous.push(serializeMatch(api.findGetActiveMatch()));
    }

    api.findGoTo(3, true);
    trace.goTo = serializeMatch(api.findGetActiveMatch());
    const beforeOutOfRange = (api.findGetActiveMatch() as { numOverall: number } | undefined)?.numOverall;
    api.findGoTo(9999);
    trace.outOfRangeKeptActive = api.findGetActiveMatch()
      ? (api.findGetActiveMatch() as { numOverall: number }).numOverall === beforeOutOfRange
      : false;

    const active = api.findGetActiveMatch() as {
      node: { data: Record<string, unknown> };
      column: { colId: string };
    };
    const rawValue = active.node.data[active.column.colId];
    trace.cell = {
      numMatches: api.findGetNumMatches({ node: active.node, column: active.column }) as number,
      parts: api.findGetParts({
        node: active.node,
        column: active.column,
        value: rawValue == null ? '' : String(rawValue),
      }),
    };

    api.findClearActive();
    trace.cleared = serializeMatch(api.findGetActiveMatch());

    api.setGridOption('findSearchValue', 'AL');
    api.setGridOption('findOptions', { caseSensitive: true });
    trace.caseSensitive = api.findGetTotalMatches() as number;
    api.setGridOption('findOptions', undefined);

    api.updateGridOptions({ findSearchValue: 'aa' });
    trace.updateGridOptions = api.findGetTotalMatches() as number;

    // A multi-key batch (search + options + unrelated layout key) coalesces
    // into one reaction; the recomputed total is what the trace compares.
    api.updateGridOptions({
      findSearchValue: 'aa',
      findOptions: { caseSensitive: false },
      rowHeight: 38,
    });
    trace.multiUpdateTotal = api.findGetTotalMatches() as number;

    api.findGoTo(1);
    trace.activeBeforeRefresh = (api.findGetActiveMatch() as { numOverall: number }).numOverall;
    api.findRefresh();
    trace.refresh = api.findGetTotalMatches() as number;
    trace.activeAfterRefresh = (api.findGetActiveMatch() as { numOverall: number } | undefined)?.numOverall ?? null;

    await settle();
    trace.marks.total = document.querySelectorAll('.ag-find-match, .og-find-match').length;
    trace.marks.active = document.querySelectorAll('.ag-find-active-match, .og-find-active-match').length;
    return trace;
  });
}

// Event-delivery counts require a quiesced grid: v37's ApiEventService queues
// synchronous dispatches and flushes the backlog on the next macrotask.
// Positive counts wait on a delivery predicate so no fixed timer is involved;
// a zero-count assertion has no observable predicate, so it keeps the bounded
// settle as the only timing assumption.
export async function collectReactionCounts(page: Page) {
  return page.evaluate(async () => {
    const api = (window as unknown as { __findApi: ApiLike }).__findApi;
    const settle = (): Promise<void> => new Promise((resolve) => {
      setTimeout(resolve, 150);
    });
    const waitFor = async (predicate: () => boolean, timeout = 1000): Promise<void> => {
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        if (predicate()) return;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw new Error('find probe waitFor timed out waiting for predicate');
    };
    const serializeMatch = (match: unknown) => {
      if (!match || typeof match !== 'object') return null;
      const m = match as {
        numInMatch: number;
        numOverall: number;
        node: { rowIndex: number; rowPinned?: string | null; data: { id?: string } };
        column?: { colId: string } | null;
      };
      return {
        numInMatch: m.numInMatch,
        numOverall: m.numOverall,
        rowIndex: m.node.rowIndex,
        rowPinned: m.node.rowPinned ?? null,
        colId: m.column?.colId ?? null,
        id: m.node.data?.id ?? null,
      };
    };

    const delivered: Array<Record<string, unknown>> = [];
    api.addEventListener('findChanged', (event) => {
      delivered.push({
        findSearchValue: (event.findSearchValue as string | undefined) ?? null,
        totalMatches: event.totalMatches,
        activeMatch: serializeMatch(event.activeMatch),
      });
    });
    const measure = async (fn: () => void, expected: number): Promise<number> => {
      const before = delivered.length;
      fn();
      if (expected > 0) {
        await waitFor(() => delivered.length >= before + expected);
      } else {
        await settle();
      }
      return delivered.length - before;
    };

    api.setGridOption('findSearchValue', 'aa');
    await settle();
    api.findGoTo(1);
    // v37 queues the goTo findChanged for macrotask delivery; quiesce before
    // measuring or it would be misattributed to the next reaction (the sync
    // compat bus already delivered it inline).
    await settle();
    const activeBeforeReplay = (api.findGetActiveMatch() as { numOverall: number }).numOverall;
    // Re-setting the identical string fires no gos property event upstream:
    // zero deliveries and the active match must survive untouched.
    const sameValueReplay = await measure(() => api.setGridOption('findSearchValue', 'aa'), 0);
    const activeAfterReplay = (api.findGetActiveMatch() as { numOverall: number } | undefined)?.numOverall ?? null;
    // The same batch without a layout key: the equal search stays silent and
    // only the force-fired, actually-differing findOptions produce one event.
    const batchNoLayout = await measure(() => api.updateGridOptions({
      findSearchValue: 'aa',
      findOptions: { caseSensitive: false },
    }), 1);
    const equalOptions = await measure(() => api.setGridOption('findOptions', { caseSensitive: false }), 0);
    // context has no find option reaction and no row-model reaction upstream,
    // so an active search ignores it completely.
    const contextOnly = await measure(() => api.setGridOption('context', { trace: 1 }), 0);
    api.findGoTo(1);
    await settle();
    const activeBeforeRefresh = (api.findGetActiveMatch() as { numOverall: number }).numOverall;
    const refresh = await measure(() => api.findRefresh(), 1);
    const activeAfterRefresh = (api.findGetActiveMatch() as { numOverall: number } | undefined)?.numOverall ?? null;
    const searchUpdate = await measure(() => api.setGridOption('findSearchValue', 'a'), 1);
    return {
      sameValueReplay,
      activeKeptOnReplay: activeAfterReplay === activeBeforeReplay,
      batchNoLayout,
      equalOptions,
      contextOnly,
      refresh,
      refreshKeptActive: activeAfterRefresh === activeBeforeRefresh,
      searchUpdate,
      lastPayload: delivered[delivered.length - 1] ?? null,
    };
  });
}
