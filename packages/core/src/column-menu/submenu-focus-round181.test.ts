import { describe, expect, it, vi } from 'vitest';
import { isFocusInGrandchildSubmenu, shouldRestoreActiveOnDisabledFocus } from './submenu-focus';

describe('isFocusInGrandchildSubmenu', () => {
  it('checks the active element inside a direct grandchild layer', () => {
    const contains = vi.fn().mockReturnValue(false);
    const querySelector = vi.fn().mockReturnValue({ contains });
    expect(isFocusInGrandchildSubmenu({ querySelector }, null)).toBe(false);
    expect(querySelector).toHaveBeenCalledWith(':scope > .og-column-menu > .og-column-menu');
    expect(contains).toHaveBeenCalledWith(null);
  });

  it('accepts focus in the grandchild and handles missing layers or roots', () => {
    expect(isFocusInGrandchildSubmenu({ querySelector: () => ({ contains: () => true }) }, null)).toBe(true);
    expect(isFocusInGrandchildSubmenu({ querySelector: () => null }, null)).toBe(false);
    expect(isFocusInGrandchildSubmenu(null, null)).toBe(false);
  });
});

describe('shouldRestoreActiveOnDisabledFocus', () => {
  it('restores an enabled active item when focus enters from outside the layer', () => {
    expect(shouldRestoreActiveOnDisabledFocus(2, false, true)).toBe(true);
  });

  it('preserves same-layer disabled focus and uninitialized or disabled active state', () => {
    expect(shouldRestoreActiveOnDisabledFocus(2, true, true)).toBe(false);
    expect(shouldRestoreActiveOnDisabledFocus(-1, false, true)).toBe(false);
    expect(shouldRestoreActiveOnDisabledFocus(2, false, false)).toBe(false);
  });
});
