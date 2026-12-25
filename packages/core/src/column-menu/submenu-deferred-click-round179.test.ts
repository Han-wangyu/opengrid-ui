import { describe, expect, it } from 'vitest';
import { shouldPreventDeferredItemFocus } from './submenu-focus';

describe('shouldPreventDeferredItemFocus', () => {
  it('prevents only ordinary siblings from taking focus during a deferred transition', () => {
    expect(shouldPreventDeferredItemFocus(0, 2, false, false)).toBe(true);
    expect(shouldPreventDeferredItemFocus(null, 2, false, false)).toBe(false);
  });

  it('preserves immediate focus for submenu parents and disabled items', () => {
    expect(shouldPreventDeferredItemFocus(0, 2, false, true)).toBe(false);
    expect(shouldPreventDeferredItemFocus(0, 2, true, false)).toBe(false);
    expect(shouldPreventDeferredItemFocus(0, 0, false, false)).toBe(false);
  });
});
