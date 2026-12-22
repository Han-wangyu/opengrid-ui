import { expect, it } from 'vitest';
import {
  applyMovePreference,
  neighborMove,
  OG_DEFAULT_MENU_LABELS,
  resolveOgColumnMenu,
  type OgColumnMenuState,
  type OgMenuItemInput,
} from './column-menu';

const baseState: OgColumnMenuState = {
  sort: null,
  pinned: null,
  sortable: true,
  movable: true,
  pinnable: true,
  canAutoSizeThis: true,
  isFirst: false,
  isLast: false,
};

function texts(items: ReturnType<typeof resolveOgColumnMenu>): string[] {
  return items.map(item => item.text);
}

function tokens(items: ReturnType<typeof resolveOgColumnMenu>): Array<string> {
  return items.map(item => item.token ?? `custom:${item.key}`);
}

it('builds the observed default token order with labels and divider roles', () => {
  const resolved = resolveOgColumnMenu({ state: baseState });
  expect(tokens(resolved)).toEqual([
    'sortAscending', 'sortDescending', 'separator',
    'pinSubMenu', 'separator',
    'autoSizeThis', 'autoSizeAll', 'separator',
    'moveLeft', 'moveRight', 'separator',
    'columnChooser', 'resetColumns',
  ]);
  expect(texts(resolved)).toEqual([
    'Sort Ascending', 'Sort Descending', '',
    'Pin Column', '',
    'Autosize This Column', 'Autosize All Columns', '',
    'Move Left', 'Move Right', '',
    'Choose Columns', 'Reset Columns',
  ]);
  expect(resolved.every(item => item.role !== 'separator' || item.text === '')).toBe(true);
});

it('switches sort tokens to the state-conditional pair', () => {
  const asc = resolveOgColumnMenu({ state: { ...baseState, sort: 'asc' } });
  expect(tokens(asc).slice(0, 3)).toEqual(['sortDescending', 'sortUnSort', 'separator']);
  expect(texts(asc)[1]).toBe('Clear Sort');
  const desc = resolveOgColumnMenu({ state: { ...baseState, sort: 'desc' } });
  expect(tokens(desc).slice(0, 2)).toEqual(['sortAscending', 'sortUnSort']);
});

it('drops the sort group and its separator when not sortable', () => {
  const resolved = resolveOgColumnMenu({ state: { ...baseState, sortable: false } });
  expect(tokens(resolved)[0]).toBe('pinSubMenu');
  expect(resolved[0]!.role).toBe('menuitem');
});

it('drops the move group when immovable but keeps every other group', () => {
  const resolved = resolveOgColumnMenu({ state: { ...baseState, movable: false } });
  expect(tokens(resolved)).not.toContain('moveLeft');
  expect(tokens(resolved)).not.toContain('moveRight');
  expect(tokens(resolved)).toEqual([
    'sortAscending', 'sortDescending', 'separator',
    'pinSubMenu', 'separator',
    'autoSizeThis', 'autoSizeAll', 'separator',
    'columnChooser', 'resetColumns',
  ]);
});

it('drops the pin group and its separator when pinning is locked', () => {
  const resolved = resolveOgColumnMenu({ state: { ...baseState, pinnable: false } });
  expect(tokens(resolved)).not.toContain('pinSubMenu');
  expect(tokens(resolved)).toEqual([
    'sortAscending', 'sortDescending', 'separator',
    'autoSizeThis', 'autoSizeAll', 'separator',
    'moveLeft', 'moveRight', 'separator',
    'columnChooser', 'resetColumns',
  ]);
});

it('drops only autoSizeThis when the column opts out of autosizing', () => {
  const resolved = resolveOgColumnMenu({ state: { ...baseState, canAutoSizeThis: false } });
  expect(tokens(resolved)).toContain('autoSizeAll');
  expect(tokens(resolved)).not.toContain('autoSizeThis');
});

it('marks edge move items disabled without removing them', () => {
  const first = resolveOgColumnMenu({ state: { ...baseState, isFirst: true } });
  const moveLeft = first.find(item => item.token === 'moveLeft')!;
  const moveRight = first.find(item => item.token === 'moveRight')!;
  expect(moveLeft.disabled).toBe(true);
  expect(moveLeft.role).toBe('menuitem');
  expect(moveRight.disabled).toBe(false);
  const last = resolveOgColumnMenu({ state: { ...baseState, isLast: true } });
  expect(last.find(item => item.token === 'moveRight')!.disabled).toBe(true);
});

it('resolves the pin submenu as three radios reflecting pinned state', () => {
  const unpinned = resolveOgColumnMenu({ state: baseState });
  const pin = unpinned.find(item => item.token === 'pinSubMenu')!;
  expect(pin.role).toBe('menuitem');
  expect(pin.subMenu?.map(item => item.text)).toEqual(['No Pin', 'Pin Left', 'Pin Right']);
  expect(pin.subMenu?.map(item => item.checked)).toEqual([true, false, false]);
  expect(pin.subMenu?.every(item => item.role === 'menuitemradio')).toBe(true);
  const left = resolveOgColumnMenu({ state: { ...baseState, pinned: 'left' } });
  const sub = left.find(item => item.token === 'pinSubMenu')!.subMenu!;
  expect(sub.map(item => item.checked)).toEqual([false, true, false]);
});

it('standalone pin tokens render as checked radios', () => {
  const items: OgMenuItemInput[] = ['clearPinned', 'pinLeft', 'pinRight'];
  const resolved = resolveOgColumnMenu({ items, state: { ...baseState, pinned: 'right' } });
  expect(resolved.map(item => item.checked)).toEqual([false, false, true]);
  expect(resolved.every(item => item.role === 'menuitemradio')).toBe(true);
});

it('custom lists fully replace defaults and silently drop unknown tokens', () => {
  const items: OgMenuItemInput[] = [
    'separator', 'separator', 'pinLeft', 'separator', 'notARealToken', 'separator',
    { name: 'Only Name' },
  ];
  const resolved = resolveOgColumnMenu({ items, state: baseState });
  expect(texts(resolved)).toEqual(['Pin Left', '', 'Only Name']);
  expect(resolved[2]!.kind).toBe('custom');
  expect(resolved[2]!.custom?.name).toBe('Only Name');
});

it('trims leading and trailing separators and collapses runs', () => {
  const items: OgMenuItemInput[] = ['separator', 'pinLeft', 'separator', 'separator', 'pinRight', 'separator'];
  const resolved = resolveOgColumnMenu({ items, state: baseState });
  expect(tokens(resolved)).toEqual(['pinLeft', 'separator', 'pinRight']);
});

it('resolves explicit empty lists to zero items and never falls back to defaults', () => {
  expect(resolveOgColumnMenu({ items: [], state: { ...baseState, movable: false, sortable: false, canAutoSizeThis: false } }))
    .toEqual([]);
  expect(resolveOgColumnMenu({ items: ['separator', 'separator'], state: baseState })).toEqual([]);
  expect(resolveOgColumnMenu({ items: ['notARealToken'], state: baseState })).toEqual([]);
});

it('falls back to the default token list only when items is omitted', () => {
  const resolved = resolveOgColumnMenu({ state: baseState });
  expect(resolved.length).toBeGreaterThan(0);
  expect(tokens(resolved)).toContain('columnChooser');
});

it('maps custom radio roles, checked state and nested submenus', () => {
  const items: OgMenuItemInput[] = [{
    name: 'Parent',
    menuItemRole: 'menuitemradio',
    checked: true,
    disabled: true,
    tooltip: 'hint',
    subMenu: ['pinRight', { name: 'Child', ariaLabel: 'child label' }],
  }];
  const [parent] = resolveOgColumnMenu({ items, state: baseState });
  expect(parent!.role).toBe('menuitemradio');
  expect(parent!.checked).toBe(true);
  expect(parent!.disabled).toBe(true);
  expect(parent!.tooltip).toBe('hint');
  expect(parent!.subMenu?.map(item => item.text)).toEqual(['Pin Right', 'Child']);
  expect(parent!.subMenu?.[1]!.ariaLabel).toBe('child label');
});

it('derives checkbox roles from boolean checked without hiding an explicit menuitem tick', () => {
  const items: OgMenuItemInput[] = [
    { name: 'Checked True', checked: true },
    { name: 'Checked False', checked: false },
    { name: 'Explicit Item', checked: true, menuItemRole: 'menuitem' },
    { name: 'Checkbox Without Checked', menuItemRole: 'menuitemcheckbox' },
    { name: 'Parent', subMenu: [{ name: 'Nested', checked: true }] },
  ];
  const resolved = resolveOgColumnMenu({ items, state: baseState });
  expect(resolved.map(item => item.role)).toEqual([
    'menuitemcheckbox', 'menuitemcheckbox', 'menuitem', 'menuitem', 'menuitem',
  ]);
  expect(resolved.map(item => item.checked)).toEqual([true, false, true, undefined, undefined]);
  expect(resolved[4]!.subMenu![0]).toMatchObject({
    role: 'menuitemcheckbox', checked: true,
  });
});

it('honors label overrides without touching the default label table', () => {
  const resolved = resolveOgColumnMenu({
    items: ['resetColumns'],
    state: baseState,
    labels: { resetColumns: 'Zurücksetzen' },
  });
  expect(resolved[0]!.text).toBe('Zurücksetzen');
  expect(OG_DEFAULT_MENU_LABELS.resetColumns).toBe('Reset Columns');
});

it('applies move preferences and one-step neighbor moves over flat leaf order', () => {
  expect(applyMovePreference(['a', 'b', 'c'], ['c', 'x', 'c', 'a'])).toEqual(['c', 'a', 'b']);
  expect(neighborMove(['a', 'b', 'c'], 'a', -1)).toBeUndefined();
  expect(neighborMove(['a', 'b', 'c'], 'c', 1)).toBeUndefined();
  expect(neighborMove(['a', 'b', 'c'], 'a', 1)).toEqual(['b', 'a', 'c']);
  expect(neighborMove(['a', 'b', 'c'], 'c', -1)).toEqual(['a', 'c', 'b']);
});
