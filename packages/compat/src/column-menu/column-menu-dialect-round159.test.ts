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

describe('round159 withActionParams nullish custom entries', () => {
  it('preserves nullish values and still wraps nested actions', () => {
    const childAction = vi.fn();
    const raw = [
      null,
      undefined,
      {
        name: 'Parent',
        subMenu: [null, { name: 'Child', action: childAction }],
      },
    ];
    const options = {
      getColumnMenuItems: () => raw as unknown as string[],
    } as unknown as CompatGridOptions;
    const dialect = createMenuDialect(() => options, api);
    const params: OgMenuCallbackParams = {
      column, def: {}, defaultItems: ['pinLeft'],
    };
    const items = dialect.resolveRawItems({ def: {} } as never, params)!;
    expect(items[0]).toBeNull();
    expect(items[1]).toBeUndefined();
    const parent = items[2] as OgMenuItemDef;
    expect(parent.name).toBe('Parent');
    const child = parent.subMenu![1] as OgMenuItemDef;
    child.action?.();
    expect(childAction).toHaveBeenCalledOnce();
    expect(childAction.mock.calls[0]![0]).toMatchObject({
      api,
      columnGroup: null,
      context: undefined,
      node: null,
      value: undefined,
    });
    expect(childAction.mock.calls[0]![0].column.getId()).toBe('a');
  });
});
