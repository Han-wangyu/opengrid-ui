import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { guardMenuAnchor } from './menu-anchor-guard';

const observe = vi.fn();
const disconnect = vi.fn();
let mutate = (): void => {};
let observing = false;
let columnIndex = 0;

beforeEach(() => {
  observe.mockClear();
  disconnect.mockReset();
  observing = true;
  columnIndex = 0;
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
    const anchor = { isConnected: true, getAttribute: () => null };
    const detach = vi.fn();
    const cleanup = guardMenuAnchor(
      root as unknown as HTMLElement,
      anchor as unknown as HTMLElement,
      true,
      detach,
      () => columnIndex,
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

  it('does not treat later scrolling as the original non-scroll unmount', () => {
    const scroll = { addEventListener: vi.fn(), removeEventListener: vi.fn(), scrollLeft: 0 };
    const root = { querySelector: () => scroll };
    const anchor = { isConnected: true, getAttribute: () => null };
    const detach = vi.fn();
    const cleanup = guardMenuAnchor(
      root as unknown as HTMLElement,
      anchor as unknown as HTMLElement,
      false,
      detach,
      () => columnIndex,
    );

    anchor.isConnected = false;
    mutate();
    scroll.scrollLeft = 200;
    mutate();
    expect(detach).not.toHaveBeenCalled();
    expect(disconnect).not.toHaveBeenCalled();
    cleanup();
  });

  it('does not attribute an earlier small scroll to a column move', () => {
    const scroll = { addEventListener: vi.fn(), removeEventListener: vi.fn(), scrollLeft: 0 };
    const root = { querySelector: () => scroll };
    const anchor = { isConnected: true, getAttribute: () => null };
    const detach = vi.fn();
    const cleanup = guardMenuAnchor(
      root as unknown as HTMLElement,
      anchor as unknown as HTMLElement,
      false,
      detach,
      () => columnIndex,
    );

    scroll.scrollLeft = 30;
    columnIndex = 14;
    anchor.isConnected = false;
    mutate();
    expect(detach).not.toHaveBeenCalled();
    cleanup();
  });

  it('does not let an unrelated offscreen move suppress a later scroll close', () => {
    const scroll = { addEventListener: vi.fn(), removeEventListener: vi.fn(), scrollLeft: 0 };
    const root = { querySelector: () => scroll, querySelectorAll: () => [] };
    const anchor = { isConnected: true, getAttribute: () => 'c0' };
    const detach = vi.fn();
    const cleanup = guardMenuAnchor(
      root as unknown as HTMLElement,
      anchor as unknown as HTMLElement,
      false,
      detach,
      () => columnIndex,
    );

    mutate();
    scroll.scrollLeft = 1600;
    anchor.isConnected = false;
    mutate();
    expect(detach).toHaveBeenCalledOnce();
    cleanup();
  });

  it('rebinds a remounted header and still dismisses when it really scrolls away', () => {
    const scroll = { addEventListener: vi.fn(), removeEventListener: vi.fn(), scrollLeft: 0 };
    const replacement = { isConnected: true, getAttribute: (name: string) => name === 'data-og-col-id' ? 'c2' : null };
    const root = {
      querySelector: () => scroll,
      querySelectorAll: () => [replacement],
    };
    const anchor = { isConnected: true, getAttribute: () => 'c2' };
    const detach = vi.fn();
    const cleanup = guardMenuAnchor(
      root as unknown as HTMLElement,
      anchor as unknown as HTMLElement,
      false,
      detach,
      () => columnIndex,
    );

    anchor.isConnected = false;
    mutate();
    scroll.scrollLeft = 200;
    mutate();
    expect(detach).not.toHaveBeenCalled();

    replacement.isConnected = false;
    scroll.scrollLeft = 1600;
    mutate();
    expect(detach).toHaveBeenCalledOnce();
    cleanup();
  });

  it.each([0, 1600])('handles unpinning after center scrollLeft %i', scrollLeft => {
    const scroll = { addEventListener: vi.fn(), removeEventListener: vi.fn(), scrollLeft: 0 };
    const root = { querySelector: () => scroll, querySelectorAll: () => [] };
    let pinned: string | null = null;
    const anchor = {
      isConnected: true,
      getAttribute: (name: string) => name === 'data-og-pinned' ? pinned : 'c0',
    };
    const detach = vi.fn();
    const cleanup = guardMenuAnchor(
      root as unknown as HTMLElement,
      anchor as unknown as HTMLElement,
      false,
      detach,
      () => columnIndex,
    );

    pinned = 'left';
    mutate();
    scroll.scrollLeft = 1600;
    mutate();
    pinned = null;
    scroll.scrollLeft = scrollLeft;
    anchor.isConnected = false;
    mutate();
    expect(detach).toHaveBeenCalledTimes(scrollLeft === 1600 ? 1 : 0);
    cleanup();
  });

  it.each([0, 1600])('uses a zero scroll baseline for an initially pinned anchor (final %i)', scrollLeft => {
    const scroll = { addEventListener: vi.fn(), removeEventListener: vi.fn(), scrollLeft: 1600 };
    const root = { querySelector: () => scroll, querySelectorAll: () => [] };
    let pinned: string | null = 'left';
    const anchor = {
      isConnected: true,
      getAttribute: (name: string) => name === 'data-og-pinned' ? pinned : 'c0',
    };
    const detach = vi.fn();
    const cleanup = guardMenuAnchor(
      root as unknown as HTMLElement,
      anchor as unknown as HTMLElement,
      false,
      detach,
      () => columnIndex,
    );

    mutate();
    expect(detach).not.toHaveBeenCalled();
    scroll.scrollLeft = scrollLeft;
    pinned = null;
    anchor.isConnected = false;
    mutate();
    expect(detach).toHaveBeenCalledTimes(scrollLeft === 1600 ? 1 : 0);
    cleanup();
  });

  it('falls back to the root and observes without adding a wheel lock', () => {
    const add = vi.fn();
    const remove = vi.fn();
    const root = { querySelector: () => null, addEventListener: add, removeEventListener: remove };
    const detach = vi.fn();
    const cleanup = guardMenuAnchor(
      root as unknown as HTMLElement,
      { isConnected: true, getAttribute: () => null } as unknown as HTMLElement,
      false,
      detach,
      () => columnIndex,
    );

    expect(add).not.toHaveBeenCalled();
    mutate();
    expect(detach).not.toHaveBeenCalled();
    cleanup();
    expect(remove).toHaveBeenCalledWith('wheel', expect.any(Function));
    expect(disconnect).toHaveBeenCalledOnce();
  });
});
