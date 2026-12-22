import { describe, expect, it, vi } from 'vitest';
import { createGridApi, type ApiContext } from './grid-api';

function contextWith(handle: unknown): ApiContext {
  let destroyed = false;
  return {
    id: 'grid-batch-test',
    getHandle: () => handle as never,
    reveal: (...args) => (handle as { scrollToRow(...args: [number | null, string?]): void } | null)?.scrollToRow(...args),
    isDestroyed: () => destroyed,
    destroy: () => { destroyed = true; },
  };
}

describe('createGridApi batch editing bridge', () => {
  it('bridges startEditingCell onto the grid handle batch and returns void', () => {
    const startEditingCell = vi.fn(() => true);
    const stopEditing = vi.fn();
    const handle = { scrollToRow: vi.fn(), batch: { startEditingCell, stopEditing } };
    const api = createGridApi(contextWith(handle)) as unknown as Record<string, (...args: unknown[]) => unknown>;

    const result = api.startEditingCell?.({ rowIndex: 2, colKey: 'name' });
    expect(result).toBeUndefined();
    expect(startEditingCell).toHaveBeenCalledWith({ rowIndex: 2, columnId: 'name' });

    api.startEditingCell?.({ rowIndex: 0, colKey: 'city', rowPinned: 'top', key: 'x' });
    expect(startEditingCell).toHaveBeenLastCalledWith({ rowIndex: 0, columnId: 'city', rowPinned: 'top', key: 'x' });

    // A Column-shaped colKey resolves through its colId field.
    api.startEditingCell?.({ rowIndex: 1, colKey: { colId: 'score' } });
    expect(startEditingCell).toHaveBeenLastCalledWith({ rowIndex: 1, columnId: 'score' });

    // v37 Column beans expose getColId()/getId(); both dialects resolve.
    api.startEditingCell?.({ rowIndex: 1, colKey: { getColId: () => 'upper' } });
    expect(startEditingCell).toHaveBeenLastCalledWith({ rowIndex: 1, columnId: 'upper' });
    api.startEditingCell?.({ rowIndex: 1, colKey: { getId: () => 'city' } });
    expect(startEditingCell).toHaveBeenLastCalledWith({ rowIndex: 1, columnId: 'city' });

    api.stopEditing?.(true);
    expect(stopEditing).toHaveBeenCalledWith(true);
    api.stopEditing?.();
    expect(stopEditing).toHaveBeenLastCalledWith(false);
    api.stopEditing?.('yes');
    expect(stopEditing).toHaveBeenLastCalledWith(false);
  });

  it('accepts numeric-string row indexes like the upstream runtime', () => {
    const startEditingCell = vi.fn();
    const handle = { scrollToRow: vi.fn(), batch: { startEditingCell, stopEditing: vi.fn() } };
    const api = createGridApi(contextWith(handle)) as unknown as Record<string, (...args: unknown[]) => unknown>;

    api.startEditingCell?.({ rowIndex: '0', colKey: 'name' });
    expect(startEditingCell).toHaveBeenCalledWith({ rowIndex: 0, columnId: 'name' });
  });

  it('silently refuses malformed startEditingCell params without touching the handle', () => {
    const startEditingCell = vi.fn();
    const handle = { scrollToRow: vi.fn(), batch: { startEditingCell, stopEditing: vi.fn() } };
    const api = createGridApi(contextWith(handle)) as unknown as Record<string, (...args: unknown[]) => unknown>;

    for (const params of [
      { rowIndex: -1, colKey: 'name' },
      { rowIndex: 1.5, colKey: 'name' },
      { rowIndex: NaN, colKey: 'name' },
      { rowIndex: '', colKey: 'name' },
      { rowIndex: 'nope', colKey: 'name' },
      { rowIndex: 0, colKey: 42 },
      { rowIndex: 0, colKey: { weird: true } },
      null,
      {},
    ]) {
      expect(() => api.startEditingCell?.(params)).not.toThrow();
    }
    // An unrecognized rowPinned value falls back to a body edit, exactly like
    // the upstream runtime, rather than refusing the whole call.
    api.startEditingCell?.({ rowIndex: 0, colKey: 'name', rowPinned: 'middle' });
    expect(startEditingCell).toHaveBeenCalledWith({ rowIndex: 0, columnId: 'name' });
    expect(startEditingCell).toHaveBeenCalledOnce();
  });

  it('stays silent when the editing bridge runs without a handle', () => {
    const api = createGridApi(contextWith(null)) as unknown as Record<string, (...args: unknown[]) => unknown>;
    expect(() => api.startEditingCell?.({ rowIndex: 0, colKey: 'name' })).not.toThrow();
    expect(() => api.stopEditing?.(true)).not.toThrow();
  });
});
