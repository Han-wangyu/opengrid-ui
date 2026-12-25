import { describe, expect, it } from 'vitest';
import { shouldDeferOpenParentHover, shouldDeferSiblingHover, shouldRestoreParentFocus } from './submenu-focus';

describe('shouldDeferSiblingHover', () => {
  it('activates a hovered item immediately when no other submenu is open', () => {
    expect(shouldDeferSiblingHover(null, 0, false)).toBe(false);
    expect(shouldDeferSiblingHover(null, 2, true)).toBe(false);
  });

  it('keeps the open parent transition immediate when re-entering it', () => {
    expect(shouldDeferSiblingHover(1, 1, false)).toBe(false);
  });

  it('defers enabled sibling changes while another parent is open', () => {
    expect(shouldDeferSiblingHover(0, 2, false)).toBe(true);
    expect(shouldDeferSiblingHover(2, 0, false)).toBe(true);
    expect(shouldDeferSiblingHover(0, 2, true)).toBe(false);
  });

  it('defers an already-open parent only while focus remains in its submenu', () => {
    expect(shouldDeferOpenParentHover(1, 1, false, true)).toBe(true);
    expect(shouldDeferOpenParentHover(1, 1, false, false)).toBe(false);
    expect(shouldDeferOpenParentHover(1, 1, true, true)).toBe(false);
    expect(shouldDeferOpenParentHover(0, 1, false, true)).toBe(false);
    expect(shouldDeferOpenParentHover(null, 1, false, true)).toBe(false);
  });

  it('does not steal focus from an ancestor menu after pointer transition', () => {
    const active = {} as Node;
    const layer = (own: boolean, ancestor: boolean) => ({
      contains: (node: Node | null) => node === active && own,
      parentElement: { closest: () => ({ contains: () => ancestor }) },
    });
    expect(shouldRestoreParentFocus(layer(true, true), active)).toBe(true);
    expect(shouldRestoreParentFocus(layer(false, true), active)).toBe(false);
    expect(shouldRestoreParentFocus(layer(false, false), active)).toBe(true);
    expect(shouldRestoreParentFocus(null, active)).toBe(true);
  });
});
