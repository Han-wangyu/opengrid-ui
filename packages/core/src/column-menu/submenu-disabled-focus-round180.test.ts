import { describe, expect, it } from 'vitest';
import { shouldInitializeActiveOnDisabledFocus } from './submenu-focus';

describe('shouldInitializeActiveOnDisabledFocus', () => {
  it('initializes an uninitialized hover-opened layer at the first enabled item', () => {
    expect(shouldInitializeActiveOnDisabledFocus(-1, 0)).toBe(true);
    expect(shouldInitializeActiveOnDisabledFocus(-1, 2)).toBe(true);
  });

  it('leaves settled layers and all-disabled layers unchanged', () => {
    expect(shouldInitializeActiveOnDisabledFocus(0, 0)).toBe(false);
    expect(shouldInitializeActiveOnDisabledFocus(2, 0)).toBe(false);
    expect(shouldInitializeActiveOnDisabledFocus(-1, -1)).toBe(false);
  });
});
