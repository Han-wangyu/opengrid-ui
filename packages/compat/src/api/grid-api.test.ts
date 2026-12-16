import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createGridApi, type ApiContext } from './grid-api';
import { resetDiagnostics } from '../diagnostics';
import { KNOWN_API_METHODS } from '../manifest';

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
    expect(api.findGetActiveMatch?.()).toBeUndefined();
    expect(api.findGetNumMatches?.()).toBeUndefined();
    expect(api.findGetParts?.()).toBeUndefined();
    expect(api.findGetTotalMatches?.()).toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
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
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const api = createGridApi(contextWith(null)) as unknown as Record<string, () => unknown>;
      const result = api[name]?.();
      expect(result).toBe(booleanSegment.test(name) ? false : undefined);
      warn.mockRestore();
    }
  });
});
