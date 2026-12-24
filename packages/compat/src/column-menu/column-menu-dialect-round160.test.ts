import { describe, expect, it, vi } from 'vitest';
import type { OgMenuCallbackParams, OgColumnRef } from '@opengrid-ui/core/column-menu';
import type { CompatGridApi, CompatGridOptions } from '../types';
import { createMenuDialect } from './column-menu-dialect';
import type { OgMenuItemDef } from '@opengrid-ui/core';

const api = { getGridId: () => 'grid-1' } as CompatGridApi;
const column: OgColumnRef = {
  getId: () => 'a', getDef: () => ({}), isVisible: () => true,
  getPin: () => null, getWidth: () => 80, getVisibleIndex: () => 0,
};

describe('round160 menu dialect non-array submenus', () => {
  it('does not recurse into invalid values and still wraps valid children', () => {
    const childAction = vi.fn();
    const raw = [
      { name: 'Bad', subMenu: 'not-an-array' },
      { name: 'Good', subMenu: [{ name: 'Child', action: childAction }] },
    ];
    const options = {
      getColumnMenuItems: () => raw as unknown as string[],
    } as unknown as CompatGridOptions;
    const dialect = createMenuDialect(() => options, api);
    const params: OgMenuCallbackParams = { column, def: {}, defaultItems: ['pinLeft'] };
    const items = dialect.resolveRawItems({ def: {} } as never, params)!;
    expect(items[0]).toBe(raw[0]);
    const good = items[1] as OgMenuItemDef;
    const child = good.subMenu![0] as OgMenuItemDef;
    child.action?.();
    expect(childAction).toHaveBeenCalledOnce();
  });
});
