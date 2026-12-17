import type { Page } from '@playwright/test';

interface ApiLike {
  addEventListener(type: string, listener: (event: Record<string, unknown>) => void): void;
  [method: string]: (...args: unknown[]) => unknown;
}

// Dynamic option writes: replaced references, same-reference in-place
// mutations (the v37 api force-fire semantics), structural column changes and
// the null clear reaching the DOM. The same script runs on both grids, so the
// trace is equality-compared with no hand-computed expectations.
export async function collectDynamicTrace(page: Page) {
  return page.evaluate(async () => {
    const api = (window as unknown as { __findApi: ApiLike }).__findApi;
    const waitFor = async (predicate: () => boolean, timeout = 1000): Promise<void> => {
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        if (predicate()) return;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw new Error('find probe waitFor timed out waiting for predicate');
    };
    const marks = (): number => document.querySelectorAll('.ag-find-match, .og-find-match').length;

    api.setGridOption('findSearchValue', 'a');
    await waitFor(() => marks() > 0);
    const initialTotal = api.findGetTotalMatches() as number;

    const firstRows = api.getGridOption('rowData') as Array<Record<string, unknown>>;
    api.setGridOption('rowData', [...firstRows, { id: 'rx', word: 'alpha', score: 1, note: 'extra alpha' }]);
    await waitFor(() => (api.findGetTotalMatches() as number) !== initialTotal);
    const replacedRowData = api.findGetTotalMatches() as number;

    // Same reference, mutated in place: v37 force-fires object-typed api
    // writes, so the pushed row must be discovered without a new array identity.
    const liveRows = api.getGridOption('rowData') as Array<Record<string, unknown>>;
    const beforePush = api.findGetTotalMatches() as number;
    liveRows.push({ id: 'ry', word: 'gamma', score: 1, note: '' });
    api.setGridOption('rowData', liveRows);
    await waitFor(() => (api.findGetTotalMatches() as number) !== beforePush);
    const sameRefTotal = api.findGetTotalMatches() as number;
    // Cell renderers repaint asynchronously of the engine count on both sides;
    // wait for the DOM to converge so the mark sample measures settled output.
    await waitFor(() => marks() === sameRefTotal);
    const sameRefMarks = marks();

    api.setGridOption('columnDefs', [
      { field: 'id' },
      { field: 'word' },
    ]);
    await waitFor(() => (api.findGetTotalMatches() as number) < sameRefTotal);
    const shrunkColumnsTotal = api.findGetTotalMatches() as number;
    await waitFor(() => marks() === shrunkColumnsTotal);
    const shrunkColumnsMarks = marks();

    const pinnedBefore = api.findGetTotalMatches() as number;
    api.setGridOption('pinnedTopRowData', []);
    await waitFor(() => (api.findGetTotalMatches() as number) !== pinnedBefore);
    const pinnedRemovedTotal = api.findGetTotalMatches() as number;

    api.setGridOption('findSearchValue', null);
    await waitFor(() => marks() === 0);
    return {
      initialTotal,
      replacedRowData,
      sameRefTotal,
      sameRefMarks,
      shrunkColumnsTotal,
      shrunkColumnsMarks,
      pinnedRemovedTotal,
      clearedTotal: api.findGetTotalMatches() as number,
      clearedMarks: marks(),
      activeAfterClear: api.findGetActiveMatch() ?? null,
    };
  });
}

// Cross-container navigation on a dataset where pinned rows actually match.
// 'match' hits one top and one bottom row with zero center matches; 'a' hits
// all three containers. next/previous are structural ports on both sides, so
// the walks compare equal. goTo carries a known upstream boundary bug (parity
// notes section 5), so its routing is recorded for reference but only asserted
// against the walk-derived expectation on OpenGrid.
export async function collectPinnedNavTrace(page: Page) {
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
    const walk = async (steps: number, move: () => void): Promise<Array<Match | null>> => {
      const out: Array<Match | null> = [];
      for (let i = 0; i < steps; i += 1) {
        move();
        out.push(serializeMatch(api.findGetActiveMatch()));
      }
      return out;
    };

    api.setGridOption('findSearchValue', 'match');
    await waitFor(() => (api.findGetTotalMatches() as number) === 2);
    api.findGoTo(1);
    const twoContainerNext = await walk(3, () => api.findNext());
    const twoContainerPrevious = await walk(3, () => api.findPrevious());

    api.setGridOption('findSearchValue', 'a');
    const totalA = api.findGetTotalMatches() as number;
    await waitFor(() => document.querySelectorAll('.ag-find-match, .og-find-match').length > 0);
    // No active match after a search change: next() starts at overall match 1
    // and N steps enumerate matches 1..N in container order, which is the same
    // ordering goTo(k) must route to.
    const fullWalk = await walk(totalA, () => api.findNext());
    const expectedRouting = fullWalk.map((match) => match?.rowPinned ?? null);
    const goToRouting: Array<string | null> = [];
    for (let match = 1; match <= totalA; match += 1) {
      api.findGoTo(match, true);
      const active = api.findGetActiveMatch() as { node: { rowPinned?: string | null } };
      goToRouting.push(active.node.rowPinned ?? null);
    }
    return {
      totalMatch: 2,
      twoContainerNext,
      twoContainerPrevious,
      totalA,
      fullWalk,
      expectedRouting,
      goToRouting,
    };
  });
}

// The text-decoration extension point is side-specific: v37 hard-codes
// underline with no theme variable, OpenGrid exposes --og-find-* overrides
// defaulting to none. The probe reports computed values plus the flavor so
// each side gets its own explicit expectation.
export async function collectCssTrace(page: Page) {
  return page.evaluate(async () => {
    const api = (window as unknown as { __findApi: ApiLike }).__findApi;
    const waitFor = async (predicate: () => boolean, timeout = 1000): Promise<void> => {
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        if (predicate()) return;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw new Error('find probe waitFor timed out waiting for predicate');
    };
    const opengrid = Boolean(document.querySelector('.og-find-match') || document.querySelector('[data-opengrid]'));
    const markSelector = opengrid ? '.og-find-match' : '.ag-find-match';
    api.setGridOption('findSearchValue', 'aa');
    await waitFor(() => document.querySelectorAll(markSelector).length > 0);
    const readDecoration = (): string => getComputedStyle(document.querySelector(markSelector) as Element).textDecorationLine;
    const defaultDecoration = readDecoration();

    const style = document.createElement('style');
    style.setAttribute('data-probe', 'find-css');
    style.textContent = opengrid
      ? ':root{--og-find-match-text-decoration:underline}'
      // v37 has no text-decoration variable; override the color token instead
      // to prove --ag-* theme variables still resolve through the mark rule.
      : ':root{--ag-find-match-color:rgb(1, 2, 3)}';
    document.head.appendChild(style);
    await waitFor(() => {
      if (opengrid) return readDecoration().includes('underline');
      return getComputedStyle(document.querySelector(markSelector) as Element).color === 'rgb(1, 2, 3)';
    });
    const overriddenDecoration = readDecoration();
    const overriddenColor = getComputedStyle(document.querySelector(markSelector) as Element).color;
    style.remove();
    return { flavor: opengrid ? 'opengrid' : 'reference', defaultDecoration, overriddenDecoration, overriddenColor };
  });
}

// v37 EventService.addCommon attaches api and the live context to every
// dispatched event, so the compat facade's identical enrichment is conformance
// rather than a superset: both sides must deliver the context the grid held
// when the event fired.
export async function collectContextTrace(page: Page) {
  return page.evaluate(async () => {
    const api = (window as unknown as { __findApi: ApiLike }).__findApi;
    const waitFor = async (predicate: () => boolean, timeout = 1000): Promise<void> => {
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        if (predicate()) return;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw new Error('find probe waitFor timed out waiting for predicate');
    };
    const seen: Array<Record<string, unknown>> = [];
    api.addEventListener('findChanged', (event) => {
      seen.push({ hasContext: 'context' in event, context: (event as { context?: unknown }).context ?? null });
    });
    api.setGridOption('context', { traceId: 42 });
    api.setGridOption('findSearchValue', 'al');
    await waitFor(() => seen.length > 0);
    return seen[seen.length - 1] ?? null;
  });
}

// Regression for the no-pinned render loop: a grid whose pinned options are
// absent used to rebuild its empty containers as fresh arrays on every React
// render, so a presentation-only write (context, rowHeight) rebound the model
// and emitted a spurious findChanged. The same script also proves getFindText
// keeps reading the live context through an explicit findRefresh.
export async function collectNoPinnedTrace(page: Page) {
  return page.evaluate(async () => {
    const api = (window as unknown as { __findApiNoPinned: ApiLike }).__findApiNoPinned;
    const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 150));
    const waitFor = async (predicate: () => boolean, timeout = 1000): Promise<void> => {
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        if (predicate()) return;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw new Error('find probe waitFor timed out waiting for predicate');
    };
    const delivered: number[] = [];
    api.addEventListener('findChanged', (event) => {
      delivered.push(event.totalMatches as number);
    });
    // With no context yet, the probe column renders 'ctx-none' once per row.
    api.setGridOption('findSearchValue', 'ctx-none');
    await waitFor(() => delivered.length > 0);
    const noneTotal = api.findGetTotalMatches() as number;
    const baseline = delivered.length;
    // context fires no find reaction and no row-model reaction on either side:
    // the empty-container identity must keep OpenGrid just as quiet.
    api.setGridOption('context', { tag: 'v1' });
    await settle();
    const contextEvents = delivered.length - baseline;
    // rowHeight re-runs the v37 client row model (modelUpdated -> find
    // refresh): one reference event, zero on OpenGrid. Measured separately so
    // the documented section-2 divergence never hides a context regression.
    api.setGridOption('rowHeight', 42);
    await settle();
    const rowHeightEvents = delivered.length - baseline - contextEvents;
    // findRefresh recounts against the live context: the 'ctx-none' needle now
    // matches nothing even though no find option reaction fired.
    api.findRefresh();
    const staleNeedleAfterContext = api.findGetTotalMatches() as number;
    api.setGridOption('findSearchValue', 'ctx-v1');
    await waitFor(() => (api.findGetTotalMatches() as number) === noneTotal);
    const v1Total = api.findGetTotalMatches() as number;
    api.setGridOption('context', { tag: 'v2' });
    api.findRefresh();
    const v1AfterV2Context = api.findGetTotalMatches() as number;
    api.setGridOption('findSearchValue', 'ctx-v2');
    const v2Total = api.findGetTotalMatches() as number;
    return {
      noneTotal,
      contextEvents,
      rowHeightEvents,
      staleNeedleAfterContext,
      v1Total,
      v1AfterV2Context,
      v2Total,
    };
  });
}