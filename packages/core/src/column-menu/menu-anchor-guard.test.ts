import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { guardMenuAnchor } from './menu-anchor-guard';

const observe = vi.fn();
const disconnect = vi.fn();
let mutate = (): void => {};
let observing = false;

beforeEach(() => {
  observe.mockClear();
  disconnect.mockReset();
  observing = true;
  disconnect.mockImplementation(() => { observing = false; });
  mutate = () => {};
  vi.stubGlobal('MutationObserver', class {
    constructor(callback: MutationCallback) {
      mutate = () => { if (observing) callback([], {} as MutationObserver); };
    }
    observe = observe;
    disconnect = disconnect;
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('guardMenuAnchor', () => {
  it('dismisses after the anchor disconnects following horizontal scroll', () => {
    const add = vi.fn();
    const remove = vi.fn();
    const scroll = { addEventListener: add, removeEventListener: remove, scrollLeft: 0 };
    const root = { querySelector: () => scroll };
    const anchor = { isConnected: true };
    const detach = vi.fn();
    const cleanup = guardMenuAnchor(
      root as unknown as HTMLElement,
      anchor as unknown as HTMLElement,
      true,
      detach,
    );

    expect(add).toHaveBeenCalledWith('wheel', expect.any(Function), { passive: false });
    const block = add.mock.calls[0]?.[1] as (event: WheelEvent) => void;
    const preventDefault = vi.fn();
    block({ preventDefault } as unknown as WheelEvent);
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(observe).toHaveBeenCalledWith(root, { childList: true, subtree: true });

    mutate();
    expect(detach).not.toHaveBeenCalled();
    anchor.isConnected = false;
    scroll.scrollLeft = 1200;
    mutate();
    expect(detach).toHaveBeenCalledOnce();
    expect(disconnect).toHaveBeenCalledOnce();
    mutate();
    expect(detach).toHaveBeenCalledOnce();

    cleanup();
    expect(remove).toHaveBeenCalledWith('wheel', block);
    expect(disconnect).toHaveBeenCalledTimes(2);
  });

  it('keeps the menu open when pinning or moving the anchor unmounts it without scrolling', () => {
    const scroll = { addEventListener: vi.fn(), removeEventListener: vi.fn(), scrollLeft: 0 };
    const root = { querySelector: () => scroll };
    const anchor = { isConnected: true };
    const detach = vi.fn();
    const cleanup = guardMenuAnchor(
      root as unknown as HTMLElement,
      anchor as unknown as HTMLElement,
      false,
      detach,
    );

    anchor.isConnected = false;
    mutate();
    expect(detach).not.toHaveBeenCalled();
    expect(disconnect).not.toHaveBeenCalled();

    scroll.scrollLeft = 1600;
    mutate();
    expect(detach).toHaveBeenCalledOnce();
    expect(disconnect).toHaveBeenCalledOnce();
    cleanup();
  });

  it('falls back to the root and observes without adding a wheel lock', () => {
    const add = vi.fn();
    const remove = vi.fn();
    const root = { querySelector: () => null, addEventListener: add, removeEventListener: remove };
    const detach = vi.fn();
    const cleanup = guardMenuAnchor(
      root as unknown as HTMLElement,
      { isConnected: true } as HTMLElement,
      false,
      detach,
    );

    expect(add).not.toHaveBeenCalled();
    mutate();
    expect(detach).not.toHaveBeenCalled();
    cleanup();
    expect(remove).toHaveBeenCalledWith('wheel', expect.any(Function));
    expect(disconnect).toHaveBeenCalledOnce();
  });
});
