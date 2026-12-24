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
  return resolveOgColumnMenu({
    items: items as OgMenuItemInput[],
    state,
  });
}

describe('round159 custom menu runtime edges', () => {
  it('keeps nullish root and nested entries as empty menu items', () => {
    const root = resolve([
      null,
      undefined,
      { name: 'AfterNull' },
      { name: 'Parent', subMenu: [null, { name: 'Child' }] },
    ]);
    expect(root.map(item => item.text)).toEqual(['', '', 'AfterNull', 'Parent']);
    expect(root.map(item => item.role)).toEqual([
      'menuitem', 'menuitem', 'menuitem', 'menuitem',
    ]);
    expect(root[3]!.subMenu?.map(item => item.text)).toEqual(['', 'Child']);
  });

  it('uses JavaScript truthiness for disabled and close behavior', () => {
    const [item, empty, zero] = resolve([
      { name: 'Flags', disabled: 1, suppressCloseOnSelect: 'yes' },
      { name: 'Empty', disabled: '', suppressCloseOnSelect: 0 },
      { name: 'Zero', disabled: 0, suppressCloseOnSelect: null },
    ]);
    expect(item).toMatchObject({ disabled: true, suppressCloseOnSelect: true });
    expect(empty).toMatchObject({ disabled: false, suppressCloseOnSelect: false });
    expect(zero).toMatchObject({ disabled: false, suppressCloseOnSelect: false });
  });

  it('preserves non-nullish checked values and their raw ARIA values', () => {
    const items = resolve([
      { name: 'One', checked: 1 },
      { name: 'Zero', checked: 0 },
      { name: 'False', checked: false },
      { name: 'Yes', checked: 'yes' },
      { name: 'Empty', checked: '' },
      { name: 'Null', checked: null },
      { name: 'Undefined', checked: undefined },
    ]);
    expect(items.map(item => item.role)).toEqual([
      'menuitemcheckbox', 'menuitemcheckbox', 'menuitemcheckbox',
      'menuitemcheckbox', 'menuitemcheckbox', 'menuitem', 'menuitem',
    ]);
    expect(items.map(item => item.checked)).toEqual([
      1, 0, false, 'yes', '', false, undefined,
    ]);
  });
});
