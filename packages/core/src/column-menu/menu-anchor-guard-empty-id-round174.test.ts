import { afterEach, describe, expect, it, vi } from 'vitest';
import { guardMenuAnchor } from './menu-anchor-guard';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('round174 empty-id anchor guard', () => {
  it('rebinds a remounted header whose public id is the empty string', () => {
    let mutate = (): void => {};
    let observing = true;
    vi.stubGlobal('MutationObserver', class {
      constructor(callback: MutationCallback) {
        mutate = () => { if (observing) callback([], {} as MutationObserver); };
      }
      observe = vi.fn();
      disconnect = vi.fn(() => { observing = false; });
    });
    const scroll = { addEventListener: vi.fn(), removeEventListener: vi.fn(), scrollLeft: 0 };
    const replacement = {
      isConnected: true,
      getAttribute: (name: string) => name === 'data-og-col-id' ? '' : null,
    };
    const root = {
      querySelector: () => scroll,
      querySelectorAll: () => [replacement],
    };
    const anchor = {
      isConnected: true,
      getAttribute: (name: string) => name === 'data-og-col-id' ? '' : null,
    };
    const detach = vi.fn();
    const cleanup = guardMenuAnchor(
      root as unknown as HTMLElement,
      anchor as unknown as HTMLElement,
      false,
      detach,
      () => 0,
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
});
