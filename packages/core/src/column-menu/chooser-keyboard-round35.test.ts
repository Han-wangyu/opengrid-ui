import { describe, expect, it, vi } from 'vitest';
import { routeChooserTreeKey } from './chooser-keyboard';

function press(key: string, options: { index?: number; modifiers?: Record<string, boolean> } = {}) {
  const items = Array.from({ length: 3 }, () => ({ focus: vi.fn() }));
  const index = options.index ?? 0;
  const current = items[index];
  const preventDefault = vi.fn();
  routeChooserTreeKey({
    key,
    target: { closest: () => current },
    currentTarget: { querySelectorAll: () => items },
    preventDefault,
    ...options.modifiers,
  } as never);
  return { items, preventDefault };
}

describe('round 35 chooser tree edge keys', () => {
  it.each(['shiftKey', 'ctrlKey', 'altKey', 'metaKey'])('handles Home with %s', modifier => {
    const result = press('Home', { index: 2, modifiers: { [modifier]: true } });
    expect(result.items[0]?.focus).toHaveBeenCalledOnce();
    expect(result.preventDefault).toHaveBeenCalledOnce();
  });

  it.each(['ctrlKey', 'altKey', 'metaKey'])('handles ArrowDown with %s', modifier => {
    const result = press('ArrowDown', { modifiers: { [modifier]: true } });
    expect(result.items[1]?.focus).toHaveBeenCalledOnce();
    expect(result.preventDefault).toHaveBeenCalledOnce();
  });

  it('focuses the current treeitem at first Home and last End boundaries', () => {
    const firstHome = press('Home', { index: 0 });
    expect(firstHome.items[0]?.focus).toHaveBeenCalledOnce();
    expect(firstHome.preventDefault).toHaveBeenCalledOnce();

    const lastEnd = press('End', { index: 2 });
    expect(lastEnd.items[2]?.focus).toHaveBeenCalledOnce();
    expect(lastEnd.preventDefault).toHaveBeenCalledOnce();
  });
});
