import { describe, expect, it } from 'vitest';
import { shouldCloseSubmenuOnParentHover } from './submenu-focus';

describe('shouldCloseSubmenuOnParentHover', () => {
  it('does not close when no submenu is open', () => {
    expect(shouldCloseSubmenuOnParentHover(null, false)).toBe(false);
    expect(shouldCloseSubmenuOnParentHover(null, true)).toBe(false);
  });

  it('closes an opened submenu while focus remains on the parent layer', () => {
    expect(shouldCloseSubmenuOnParentHover(0, false)).toBe(true);
    expect(shouldCloseSubmenuOnParentHover(2, false)).toBe(true);
  });

  it('preserves a submenu that owns keyboard focus', () => {
    expect(shouldCloseSubmenuOnParentHover(0, true)).toBe(false);
    expect(shouldCloseSubmenuOnParentHover(2, true)).toBe(false);
  });
});
