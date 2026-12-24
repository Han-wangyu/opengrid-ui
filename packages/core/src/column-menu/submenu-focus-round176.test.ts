import { describe, expect, it, vi } from 'vitest';
import { isFocusInSubmenu } from './submenu-focus';

function makeRoot(submenu: { contains(node: Node | null): boolean } | null) {
  const querySelector = vi.fn((_selectors: string) => submenu);
  return { querySelector, root: { querySelector } };
}

describe('isFocusInSubmenu', () => {
  it('returns false without a root or nested menu', () => {
    expect(isFocusInSubmenu(null, null)).toBe(false);
    const missing = makeRoot(null);
    expect(isFocusInSubmenu(missing.root, null)).toBe(false);
    expect(missing.querySelector).toHaveBeenCalledWith('.og-column-menu');
  });

  it('delegates to the nested menu containment check', () => {
    const contains = vi.fn((_node: Node | null) => true);
    const submenu = { contains };
    const { root } = makeRoot(submenu);
    const active = {} as Element;

    expect(isFocusInSubmenu(root, active)).toBe(true);
    expect(contains).toHaveBeenCalledWith(active);
  });

  it('returns false when the active element is outside the nested menu', () => {
    const { root } = makeRoot({ contains: () => false });
    expect(isFocusInSubmenu(root, {} as Element)).toBe(false);
  });
});
