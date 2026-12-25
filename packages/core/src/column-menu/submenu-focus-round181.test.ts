import { describe, expect, it, vi } from 'vitest';
import { isFocusInSubmenu, shouldRestoreActiveOnDisabledFocus } from './submenu-focus';

describe('isFocusInSubmenu', () => {
  it('checks the active element inside the direct child subtree', () => {
    const contains = vi.fn().mockReturnValue(false);
    const querySelector = vi.fn().mockReturnValue({ contains });
    expect(isFocusInSubmenu({ querySelector }, null)).toBe(false);
    expect(querySelector).toHaveBeenCalledWith('.og-column-menu');
    expect(contains).toHaveBeenCalledWith(null);
  });

  it('accepts focus in direct or deeper descendants and handles missing layers', () => {
    expect(isFocusInSubmenu({ querySelector: () => ({ contains: () => true }) }, null)).toBe(true);
    expect(isFocusInSubmenu({ querySelector: () => null }, null)).toBe(false);
    expect(isFocusInSubmenu(null, null)).toBe(false);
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
