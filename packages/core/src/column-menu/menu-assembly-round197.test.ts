import { expect, it } from 'vitest';
import { resolveOgColumnMenu, type OgColumnMenuState } from '../engine/column-menu';
import { omitImmovableMoves } from './menu-assembly';

const state: OgColumnMenuState = {
  sort: null,
  pinned: null,
  sortable: true,
  movable: false,
  pinnable: true,
  canAutoSizeThis: true,
  isFirst: false,
  isLast: false,
};

function resolveCustom(items: Parameters<typeof omitImmovableMoves>[0]) {
  return resolveOgColumnMenu({ state, items: omitImmovableMoves(items) });
}

it('drops explicit move tokens from immovable custom and nested lists', () => {
  const root = resolveCustom([
    'separator', 'moveLeft', 'separator', 'moveRight', 'separator', 'sortAscending',
  ]);
  expect(root.map(item => item.token)).toEqual(['sortAscending']);

  const nested = resolveCustom([
    { name: 'Moves', subMenu: ['moveLeft', 'moveRight', 'sortAscending'] },
  ]);
  expect(nested[0]?.subMenu?.map(item => item.token)).toEqual(['sortAscending']);
});

it('normalizes lists emptied only by unsupported move tokens as empty surfaces', () => {
  const resolved = resolveCustom([
    'separator', 'moveLeft', 'separator', 'moveRight', 'separator',
  ]);
  expect(resolved).toEqual([]);
});

it('leaves nullish and non-array submenu entries to engine normalization', () => {
  const items = [
    null,
    undefined,
    { name: 'Malformed', subMenu: {} },
  ] as unknown as Parameters<typeof omitImmovableMoves>[0];
  const resolved = resolveCustom(items);
  expect(resolved).toHaveLength(3);
  expect(resolved.every(item => item.kind === 'custom')).toBe(true);
});

it('preserves untouched custom arrays and parent identities', () => {
  const parent = { name: 'Parent', subMenu: ['sortAscending'] };
  const items: Parameters<typeof omitImmovableMoves>[0] = [parent];
  expect(omitImmovableMoves(items)).toBe(items);
  const changed = omitImmovableMoves([...items, 'moveLeft']);
  expect(changed[0]).toBe(parent);
});

it('keeps explicit move tokens for movable columns', () => {
  const resolved = resolveOgColumnMenu({
    state: { ...state, movable: true },
    items: ['moveLeft', 'moveRight', 'sortAscending'],
  });
  expect(resolved.map(item => item.token)).toEqual([
    'moveLeft', 'moveRight', 'sortAscending',
  ]);
});
