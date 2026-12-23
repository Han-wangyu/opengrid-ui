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
  it('locks the scroll target and dismisses only after the anchor disconnects', () => {
    const add = vi.fn();
    const remove = vi.fn();
    const scroll = { addEventListener: add, removeEventListener: remove };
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
    mutate();
    expect(detach).toHaveBeenCalledOnce();
    expect(disconnect).toHaveBeenCalledOnce();
    mutate();
    expect(detach).toHaveBeenCalledOnce();

    cleanup();
    expect(remove).toHaveBeenCalledWith('wheel', block);
    expect(disconnect).toHaveBeenCalledTimes(2);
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
