import { describe, expect, it, vi } from 'vitest';
import { isFocusInSameLayer } from './submenu-focus';

describe('isFocusInSameLayer', () => {
  it('compares the closest menu layer instead of the nested DOM root', () => {
    const root = { contains: vi.fn() };
    const target = { closest: vi.fn().mockReturnValue(root) };
    expect(isFocusInSameLayer(root, target)).toBe(true);
    expect(target.closest).toHaveBeenCalledWith('.og-column-menu');
    expect(isFocusInSameLayer(root, { closest: () => ({ contains: () => false }) })).toBe(false);
  });

  it('handles missing roots and targets', () => {
    const root = { contains: () => false };
    expect(isFocusInSameLayer(null, { closest: () => root })).toBe(false);
    expect(isFocusInSameLayer(root, null)).toBe(false);
    expect(isFocusInSameLayer(null, { closest: () => null })).toBe(false);
    expect(isFocusInSameLayer(root, {})).toBe(false);
  });
});
