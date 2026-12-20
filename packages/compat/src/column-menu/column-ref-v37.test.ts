import { describe, expect, it, vi } from 'vitest';
import type { OgColumnRef } from '@opengrid-ui/core/column-menu';
import { wrapColumnRef, wrapColumnRefs } from './column-ref-v37';

function fakeRef(overrides: Partial<OgColumnRef> = {}): OgColumnRef {
  return {
    getId: vi.fn(() => 'col-a'),
    getDef: vi.fn(() => ({ field: 'a' })),
    isVisible: vi.fn(() => true),
    getPin: vi.fn(() => 'left' as const),
    getWidth: vi.fn(() => 140),
    getVisibleIndex: vi.fn(() => 3),
    ...overrides,
  } as OgColumnRef;
}

describe('wrapColumnRef', () => {
  it('exposes the v37 structural aliases over the neutral reference', () => {
    const ref = fakeRef();
    const wrapped = wrapColumnRef(ref);
    expect(wrapped.colId).toBe('col-a');
    expect(wrapped.getColId()).toBe('col-a');
    expect(wrapped.getId()).toBe('col-a');
    expect(wrapped.getColDef()).toEqual({ field: 'a' });
    expect(wrapped.isVisible()).toBe(true);
    expect(wrapped.getPinned()).toBe('left');
    expect(wrapped.getWidth()).toBe(140);
    expect(wrapped.getActualWidth()).toBe(140);
    expect(wrapped.getActualIndex()).toBe(3);
  });

  it('keeps delegation live: every call reaches the underlying reference', () => {
    const ref = fakeRef();
    const wrapped = wrapColumnRef(ref);
    wrapped.getColId();
    wrapped.getId();
    expect(ref.getId).toHaveBeenCalledTimes(3);
    wrapped.getColDef();
    expect(ref.getDef).toHaveBeenCalledTimes(1);
  });

  it('wrapColumnRefs maps a list while preserving order', () => {
    const a = fakeRef();
    const b = fakeRef({ getId: vi.fn(() => 'col-b') });
    const wrapped = wrapColumnRefs([a, b]);
    expect(wrapped.map(column => column.colId)).toEqual(['col-a', 'col-b']);
  });
});
