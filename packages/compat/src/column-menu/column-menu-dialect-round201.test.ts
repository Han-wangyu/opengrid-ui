import { describe, expect, it, vi } from 'vitest';
import type { OgMenuCallbackParams, OgColumnRef } from '@opengrid-ui/core/column-menu';
import type { CompatGridApi, CompatGridOptions } from '../types';
import { createMenuDialect } from './column-menu-dialect';

const api = { getGridId: () => 'grid-201' } as CompatGridApi;
const column: OgColumnRef = {
  getId: () => 'c0', getDef: () => ({}), isVisible: () => true,
  getPin: () => null, getWidth: () => 120, getVisibleIndex: () => 0,
};
const params: OgMenuCallbackParams = { column, def: {}, defaultItems: ['sortAscending'] };

function resolve(def: Record<string, unknown>, options: Record<string, unknown> = {}) {
  const live = () => ({ ...options }) as CompatGridOptions;
  return createMenuDialect(live, api).resolveRawItems({ def } as never, params);
}

describe('round201 null menu provider properties', () => {
  it('falls through a null columnMenuItems property to the grid callback', () => {
    const getColumnMenuItems = vi.fn(() => ['autoSizeAll']);
    expect(resolve({ columnMenuItems: null }, { getColumnMenuItems })).toEqual(['autoSizeAll']);
    expect(getColumnMenuItems).toHaveBeenCalledOnce();
  });

  it('falls through null grid and column legacy providers in precedence order', () => {
    const getMainMenuItems = vi.fn(() => ['sortAscending']);
    expect(resolve(
      { mainMenuItems: [{ name: 'LegacyAct' }] },
      { getColumnMenuItems: null, getMainMenuItems },
    )).toEqual([{ name: 'LegacyAct' }]);
    expect(getMainMenuItems).not.toHaveBeenCalled();

    expect(resolve(
      { mainMenuItems: null },
      { getColumnMenuItems: null, getMainMenuItems },
    )).toEqual(['sortAscending']);
    expect(getMainMenuItems).toHaveBeenCalledOnce();
  });

  it('returns undefined after a null getMainMenuItems property and preserves null callback results', () => {
    expect(resolve({}, { getColumnMenuItems: null, getMainMenuItems: null })).toBeUndefined();
    expect(resolve({}, { getColumnMenuItems: () => null })).toEqual([]);
    expect(resolve({ columnMenuItems: () => null })).toEqual([]);
  });
});
