import { describe, expect, it, vi } from 'vitest';
import { routeChooserTreeKey } from './chooser-keyboard';

function press(key: string, currentIndex = 0, count = 3) {
  const items = Array.from({ length: count }, () => ({ focus: vi.fn() }));
  const current = items[currentIndex];
  const target = current
    ? { closest: () => current }
    : { closest: () => null };
  const preventDefault = vi.fn();
  routeChooserTreeKey({
    key,
    target,
    currentTarget: { querySelectorAll: () => items },
    preventDefault,
  } as never);
  return { items, preventDefault };
}

describe('round 34 chooser tree keys', () => {
  it('jumps to the first and last rendered items', () => {
    const end = press('End');
    expect(end.items[2]?.focus).toHaveBeenCalledOnce();
    expect(end.preventDefault).toHaveBeenCalledOnce();

    const home = press('Home', 2);
    expect(home.items[0]?.focus).toHaveBeenCalledOnce();
  });

  it('retains arrow navigation and ignores unrelated keys or an empty tree', () => {
    const down = press('ArrowDown', 0);
    expect(down.items[1]?.focus).toHaveBeenCalledOnce();
    const up = press('ArrowUp', 2);
    expect(up.items[1]?.focus).toHaveBeenCalledOnce();

    const enter = press('Enter');
    expect(enter.items.every(item => item.focus.mock.calls.length === 0)).toBe(true);
    expect(enter.preventDefault).not.toHaveBeenCalled();

    const emptyEnd = press('End', -1, 0);
    expect(emptyEnd.preventDefault).not.toHaveBeenCalled();
  });
});
