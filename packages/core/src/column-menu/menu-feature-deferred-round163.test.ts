import { afterEach, describe, expect, it, vi } from 'vitest';
import { OgColumnMenuFeature } from './menu-feature';
import type { OgMenuFeatureParams } from './menu-feature';

interface DeferredState {
  openKind: string | null;
  deferredMenu: number | null;
}

function feature(): { menu: OgColumnMenuFeature; state: DeferredState } {
  const menu = new OgColumnMenuFeature({} as OgMenuFeatureParams);
  return { menu, state: menu as unknown as DeferredState };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('round163 deferred menu cancellation', () => {
  it('keeps the pending target open when an old anchor detaches', () => {
    const cancel = vi.fn();
    vi.stubGlobal('cancelAnimationFrame', cancel);
    const { menu, state } = feature();
    state.openKind = null;
    state.deferredMenu = 41;

    menu.dismissPopup(undefined, true);

    expect(cancel).not.toHaveBeenCalled();
    expect(state.deferredMenu).toBe(41);
  });

  it('cancels a pending target for an explicit dismissal', () => {
    const cancel = vi.fn();
    vi.stubGlobal('cancelAnimationFrame', cancel);
    const { menu, state } = feature();
    state.openKind = null;
    state.deferredMenu = 41;

    menu.dismissPopup();

    expect(cancel).toHaveBeenCalledWith(41);
    expect(state.deferredMenu).toBeNull();
  });
});
