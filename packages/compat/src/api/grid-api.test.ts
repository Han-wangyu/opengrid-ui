import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createGridApi, type ApiContext, type FindApiBridge } from './grid-api';
import { resetDiagnostics } from '../diagnostics';
import { ACTIVE_API_METHODS, KNOWN_API_METHODS } from '../manifest';

function contextWith(handle: { scrollToRow: ReturnType<typeof vi.fn> } | null): ApiContext {
  let destroyed = false;
  return {
    gridId: 'grid-test',
    getHandle: () => handle as never,
    isDestroyed: () => destroyed,
    destroy: () => { destroyed = true; },
  };
}

describe('createGridApi', () => {
  beforeEach(() => resetDiagnostics());

  it('exposes lifecycle methods with real behavior', () => {
    const api = createGridApi(contextWith(null));
    expect(api.getGridId?.()).toBe('grid-test');
    expect(api.isDestroyed?.()).toBe(false);
    api.destroy?.();
    expect(api.isDestroyed?.()).toBe(true);
  });

  it('delegates ensureIndexVisible to the OpenGrid handle', () => {
    const scrollToRow = vi.fn();
    const api = createGridApi(contextWith({ scrollToRow }));
    api.ensureIndexVisible?.(12);
    expect(scrollToRow).toHaveBeenCalledWith(12);
  });

  it('supports the event contract through an internal emitter', () => {
    const api = createGridApi(contextWith(null));
    const listener = vi.fn();
    const event = new Event('rowClicked');
    api.addEventListener?.('rowClicked', listener);
    api.dispatchEvent?.(event);
    expect(listener).toHaveBeenCalledWith(event);
    api.removeEventListener?.('rowClicked', listener);
    api.dispatchEvent?.(event);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('delivers registered grid events with their carrier props', () => {
    let emit: ((type: string, props: Record<string, unknown>) => boolean) | undefined;
    const context: ApiContext = {
      ...contextWith(null),
      registerEmitter: (registered) => { emit = registered; },
    };
    const api = createGridApi(context);
    const listener = vi.fn();
    api.addEventListener?.('findChanged', listener);
    expect(emit).toBeDefined();
    const delivered = emit?.('findChanged', {
      type: 'findChanged',
      findSearchValue: 'al',
      totalMatches: 3,
      activeMatch: { numOverall: 1 },
    }) as boolean;
    expect(delivered).toBe(true);
    const event = listener.mock.calls[0]?.[0] as Event & Record<string, unknown>;
    expect(event.type).toBe('findChanged');
    expect(event.findSearchValue).toBe('al');
    expect(event.totalMatches).toBe(3);
    expect(event.activeMatch).toEqual({ numOverall: 1 });
  });

  it('releases the emitter on teardown and stays silent afterwards', () => {
    const teardowns: Array<() => void> = [];
    let destroyed = false;
    let emit: ((type: string, props: Record<string, unknown>) => boolean) | undefined;
    const context: ApiContext = {
      gridId: 'grid-teardown',
      getHandle: () => null,
      isDestroyed: () => destroyed,
      destroy: () => {
        destroyed = true;
        for (const teardown of teardowns) teardown();
      },
      registerEmitter: (registered) => { emit = registered; },
      registerTeardown: (fn) => teardowns.push(fn),
    };
    const api = createGridApi(context);
    const listener = vi.fn();
    api.addEventListener?.('findChanged', listener);
    const event = new Event('findChanged');
    api.dispatchEvent?.(event);
    expect(listener).toHaveBeenCalledTimes(1);
    api.destroy?.();
    // Direct dispatch becomes a silent no-op, late listeners are ignored, and
    // the registered emitter refuses to deliver into the released target.
    expect(api.dispatchEvent?.(event)).toBe(false);
    api.addEventListener?.('findChanged', vi.fn());
    expect(emit?.('findChanged', { type: 'findChanged' })).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('silences later listeners when an earlier listener destroys the grid mid-dispatch', () => {
    const api = createGridApi(contextWith(null));
    const secondListener = vi.fn();
    const firstListener = vi.fn(() => api.destroy?.());
    api.addEventListener?.('findChanged', firstListener);
    api.addEventListener?.('findChanged', secondListener);
    api.dispatchEvent?.(new Event('findChanged'));
    expect(firstListener).toHaveBeenCalledOnce();
    // DOM dispatch would otherwise continue into secondListener on the same
    // stack; the guard wrapper sees the destroyed grid and drops the call.
    expect(secondListener).not.toHaveBeenCalled();
  });

  it('stays silent when the emitter teardown runs immediately on a destroyed context', () => {
    let destroyed = true;
    let emit: ((type: string, props: Record<string, unknown>) => boolean) | undefined;
    const context: ApiContext = {
      gridId: 'grid-late-teardown',
      getHandle: () => null,
      isDestroyed: () => destroyed,
      // Mirrors create-grid: a late registration on a dead grid runs at once.
      destroy: () => { destroyed = true; },
      registerEmitter: (registered) => { emit = registered; },
      registerTeardown: (fn) => { if (destroyed) fn(); },
    };
    const api = createGridApi(context);
    const listener = vi.fn();
    api.addEventListener?.('findChanged', listener);
    expect(api.dispatchEvent?.(new Event('findChanged'))).toBe(false);
    expect(emit?.('findChanged', { type: 'findChanged' })).toBe(false);
    expect(listener).not.toHaveBeenCalled();
  });

  it('returns documented empty results for mapped-pending reads', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const api = createGridApi(contextWith(null));
    expect(api.getSelectedRows?.()).toBeUndefined();
    expect(api.isAnyFilterPresent?.()).toBe(false);
    expect(api.forEachNode?.()).toBeUndefined();
    expect(api.getFilterModel?.()).toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('returns safe empty results for module-prefixed v37 read methods', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const api = createGridApi(contextWith(null)) as unknown as Record<string, () => unknown>;
    expect(api.paginationGetCurrentPage?.()).toBeUndefined();
    expect(api.paginationGetPageSize?.()).toBeUndefined();
    expect(api.paginationGetRowCount?.()).toBeUndefined();
    expect(api.paginationGetTotalPages?.()).toBeUndefined();
    expect(api.paginationIsLastPageFound?.()).toBe(false);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('returns active find empty results without a find bridge and stays silent', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const api = createGridApi(contextWith(null)) as unknown as Record<string, (...args: unknown[]) => unknown>;
    expect(api.findGetActiveMatch?.()).toBeUndefined();
    expect(api.findGetTotalMatches?.()).toBe(0);
    expect(api.findGetNumMatches?.({ node: {}, column: null })).toBe(0);
    expect(api.findGetParts?.({ node: {}, column: null, value: '' })).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('delegates find navigation and option calls to the find bridge', () => {
    const engine = {
      next: vi.fn(),
      previous: vi.fn(),
      goTo: vi.fn(),
      clearActive: vi.fn(),
      refresh: vi.fn(),
      totalMatches: 7,
      activeMatch: { numOverall: 3 },
      getNumMatches: vi.fn(() => 2),
      getParts: vi.fn(() => [{ value: 'x' }]),
    };
    const bridge = {
      engine: vi.fn(() => engine),
      setGridOption: vi.fn(),
      updateGridOptions: vi.fn(),
      getGridOption: vi.fn(() => 'live'),
    };
    const context: ApiContext = { ...contextWith(null), find: bridge as unknown as FindApiBridge };
    const api = createGridApi(context) as unknown as Record<string, (...args: unknown[]) => unknown>;
    api.findNext?.();
    api.findPrevious?.();
    api.findGoTo?.(4, true);
    api.findClearActive?.();
    api.findRefresh?.();
    expect(engine.next).toHaveBeenCalledOnce();
    expect(engine.previous).toHaveBeenCalledOnce();
    expect(engine.goTo).toHaveBeenCalledWith(4, true);
    expect(engine.clearActive).toHaveBeenCalledOnce();
    expect(engine.refresh).toHaveBeenCalledWith(true);
    expect(api.findGetTotalMatches?.()).toBe(7);
    expect(api.findGetActiveMatch?.()).toEqual({ numOverall: 3 });
    expect(api.findGetNumMatches?.({ node: {}, column: null })).toBe(2);
    expect(api.findGetParts?.({ node: {}, column: null, value: 'v' })).toEqual([{ value: 'x' }]);
    api.setGridOption?.('findSearchValue', 'a');
    api.updateGridOptions?.({ rowData: [] });
    expect(bridge.setGridOption).toHaveBeenCalledWith('findSearchValue', 'a');
    expect(bridge.updateGridOptions).toHaveBeenCalledWith({ rowData: [] });
    expect(api.getGridOption?.('rowData')).toBe('live');
    // Non-number goTo arguments must never reach the engine.
    api.findGoTo?.('3', true);
    expect(engine.goTo).toHaveBeenCalledTimes(1);
  });

  it('rejects malformed find cell params at the api boundary', () => {
    const engine = { getNumMatches: vi.fn(), getParts: vi.fn() };
    const context: ApiContext = { ...contextWith(null), find: { engine: () => engine } as never };
    const api = createGridApi(context) as unknown as Record<string, (...args: unknown[]) => unknown>;
    expect(() => api.findGetNumMatches?.(null)).toThrow(/findGetNumMatches/);
    expect(() => api.findGetParts?.({ node: {} })).toThrow(/findGetParts/);
  });

  it('rejects mapped-pending writes instead of pretending success', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const api = createGridApi(contextWith(null));
    expect(() => api.applyTransaction?.({ add: [] })).toThrow(/mapped-pending/);
  });

  it('stays promise-safe for symbol and then access', () => {
    const api = createGridApi(contextWith(null)) as unknown as Record<symbol, unknown> & { then?: unknown };
    expect(api[Symbol.iterator]).toBeUndefined();
    expect(api.then).toBeUndefined();
  });

  it('serializes safely instead of exposing a callable toJSON', () => {
    const api = createGridApi(contextWith(null));
    expect((api as unknown as { toJSON?: unknown }).toJSON).toBeUndefined();
    expect(JSON.stringify(api)).toBe('{}');
  });

  it('honors the ordinary Object protocol instead of throwing for prototype names', () => {
    const api = createGridApi(contextWith(null));
    expect(() => String(api)).not.toThrow();
    expect(String(api)).toBe('[object Object]');
    expect(`${api}`).toBe('[object Object]');
    expect(api.valueOf()).toBe(api);
    expect(api.constructor).toBe(Object);
    expect(() => api.toLocaleString()).not.toThrow();
    expect(api.hasOwnProperty?.('getGridId')).toBe(false);
    expect(api.isPrototypeOf?.({})).toBe(false);
    expect(api.propertyIsEnumerable?.('getGridId')).toBe(false);
  });

  it('exposes __proto__ as the ordinary prototype and keeps protocol refs stable', () => {
    const api = createGridApi(contextWith(null));
    expect((api as unknown as { __proto__: unknown }).__proto__).toBe(Object.prototype);
    expect(Object.getPrototypeOf(api)).toBe(Object.prototype);
    expect(api.toString).toBe(api.toString);
    expect(api.valueOf).toBe(api.valueOf);
    expect(api.hasOwnProperty).toBe(api.hasOwnProperty);
  });

  it('rejects names outside the AG Grid 37 surface with a TypeError', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const api = createGridApi(contextWith(null)) as unknown as Record<string, () => unknown>;
    expect(() => api.totallyMadeUpMethod?.()).toThrow(TypeError);
    expect(() => api.totallyMadeUpMethod?.()).toThrow(/not part of the AG Grid 37 API surface/);
  });

  it('categorically rejects license and watermark calls', () => {
    const api = createGridApi(contextWith(null)) as unknown as Record<string, () => unknown>;
    expect(() => api.getLicenseInfo?.()).toThrow(/categorically excluded/);
    expect(() => api.setWatermarkMessage?.()).toThrow(/categorically excluded/);
    expect(() => api.validateLicense?.()).toThrow(/categorically excluded/);
    expect(() => api.isDisplayWatermark?.()).toThrow(/categorically excluded/);
    expect(() => api.getWatermarkMessage?.()).toThrow(/categorically excluded/);
    expect(() => api.setChartsLicenseManager?.()).toThrow(/categorically excluded/);
  });

  it('does not classify business names containing license as excluded machinery', () => {
    const api = createGridApi(contextWith(null)) as unknown as Record<string, () => unknown>;
    expect(() => api.getLicenseNumber?.()).toThrow(/not part of the AG Grid 37 API surface/);
  });

  it('answers the in-operator consistently with property access', () => {
    const api = createGridApi(contextWith(null));
    expect('destroy' in api).toBe(true);
    expect('getGridId' in api).toBe(true);
    expect('getSelectedRows' in api).toBe(true);
    expect('totallyMadeUpMethod' in api).toBe(false);
    expect('then' in api).toBe(false);
    expect('toJSON' in api).toBe(false);
    // Ordinary object protocol stays visible through the prototype chain.
    expect('toString' in api).toBe(true);
    expect('__proto__' in api).toBe(true);
    // Host feature-detection guards now reach the cleanup call.
    if ('destroy' in api) expect(() => api.destroy?.()).not.toThrow();
  });

  it('returns stable function references for mapped-pending methods', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const api = createGridApi(contextWith(null));
    expect(api.getSelectedRows).toBe(api.getSelectedRows);
    const other = createGridApi(contextWith(null));
    // The wrapper closes over only the name, so identity is shared across proxies.
    expect(other.getSelectedRows).toBe(api.getSelectedRows);
    warn.mockRestore();
  });

  it('never caches handlers for names outside the 272-method ledger', () => {
    const api = createGridApi(contextWith(null)) as unknown as Record<string, () => unknown>;
    // Dynamic probes get fresh ephemeral handlers, so the module cache is
    // bounded by the ledger and cannot grow without limit.
    expect(api.totallyMadeUpMethod).not.toBe(api.totallyMadeUpMethod);
    expect(() => api.totallyMadeUpMethod?.()).toThrow(/not part of the AG Grid 37 API surface/);
    // Excluded machinery is outside the ledger too: ephemeral but still
    // categorically rejected on every call.
    expect(api.getLicenseInfo).not.toBe(api.getLicenseInfo);
    expect(() => api.getLicenseInfo?.()).toThrow(/categorically excluded/);
  });

  it('pins every embedded Get/Is ledger name to the known v37 read set', () => {
    // Future-version guard: the embedded-segment heuristic is exact for v37.
    // A later upstream adding a write such as setIsActive() fails this test so
    // the classification gets an explicit decision instead of silently
    // treating the new method as an empty-result read.
    const EMBEDDED_READ_SEGMENT = /(Get|Is)[A-Z]/;
    const embedded = [...KNOWN_API_METHODS].filter(
      (name) => EMBEDDED_READ_SEGMENT.test(name)
        && !name.startsWith('get') && !name.startsWith('is') && !name.startsWith('forEach'),
    );
    expect(embedded.sort()).toEqual([
      'findGetActiveMatch', 'findGetNumMatches', 'findGetParts', 'findGetTotalMatches',
      'paginationGetCurrentPage', 'paginationGetPageSize', 'paginationGetRowCount',
      'paginationGetTotalPages', 'paginationIsLastPageFound',
    ]);

    const booleanSegment = /Is[A-Z]/;
    for (const name of embedded) {
      // Active find reads have their own concrete empty-result contract and
      // never enter the mapped-pending handler path.
      if (ACTIVE_API_METHODS.has(name)) continue;
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const api = createGridApi(contextWith(null)) as unknown as Record<string, () => unknown>;
      const result = api[name]?.();
      expect(result).toBe(booleanSegment.test(name) ? false : undefined);
      warn.mockRestore();
    }
  });
});
