import { describe, expect, it } from 'vitest';
import {
  resolveOgColumnMenu,
  type OgColumnMenuState,
  type OgMenuItemInput,
} from './column-menu';

const state: OgColumnMenuState = {
  sort: null,
  pinned: null,
  sortable: true,
  movable: true,
  pinnable: true,
  canAutoSizeThis: true,
  isFirst: false,
  isLast: false,
};

function resolve(items: unknown[]) {
  return resolveOgColumnMenu({ items: items as OgMenuItemInput[], state });
}

describe('round160 non-array submenu values', () => {
  it('normalizes truthy non-array values to an empty popup', () => {
    for (const subMenu of ['not-an-array', 42, true, {}]) {
      const [item] = resolve([{ name: 'Parent', subMenu }]);
      expect(item?.text).toBe('Parent');
      expect(item?.subMenu).toEqual([]);
    }
  });

  it('keeps valid nested arrays intact beside invalid values', () => {
    const items = resolve([
      { name: 'Bad', subMenu: 'invalid' },
      { name: 'Good', subMenu: [{ name: 'Child' }] },
    ]);
    expect(items[0]?.subMenu).toEqual([]);
    expect(items[1]?.subMenu?.map(item => item.text)).toEqual(['Child']);
  });
});
