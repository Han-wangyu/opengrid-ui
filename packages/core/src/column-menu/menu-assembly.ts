import {
  buildDefaultTokens,
  resolveOgColumnMenu,
  type OgColumnMenuState,
  type OgMenuItemInput,
  type OgResolvedMenuItem,
} from '../engine/column-menu';
import type { OgColumnRef } from './column-facade';
import type { OgLeafSeed } from './column-seed';
import type { OgColumnStateStore } from './column-state-store';
import type { OgMenuRequest } from './popup-controller';
import { displayedOrder } from './pin-zone-order';

export type BuiltMenuRequest = OgMenuRequest;

export interface OgMenuCallbackParams {
  column: OgColumnRef;
  def: unknown;
  defaultItems: string[];
}

// Host hook for custom menu-item precedence. Returning undefined signals that
// this level contributes nothing and the assembler tries the next one.
export interface OgMenuDialect {
  resolveRawItems(
    seed: OgLeafSeed,
    params: OgMenuCallbackParams,
  ): OgMenuItemInput[] | undefined;
}

export interface OgMenuAssemblyContext {
  store: OgColumnStateStore;
  dialect: OgMenuDialect;
  skipHeaderOnAutoSize: boolean;
  openChooser(launcherId: string | undefined): void;
}

export function omitImmovableMoves(items: OgMenuItemInput[]): OgMenuItemInput[] {
  const filtered: OgMenuItemInput[] = [];
  let changed = false;
  for (const item of items) {
    if (item === 'moveLeft' || item === 'moveRight') { changed = true; continue; }
    if (typeof item !== 'string' && Array.isArray(item?.subMenu)) {
      const subMenu = omitImmovableMoves(item.subMenu);
      if (subMenu !== item.subMenu) {
        changed = true;
        filtered.push({ ...item, subMenu });
        continue;
      }
    }
    filtered.push(item);
  }
  return changed ? filtered : items;
}

function tokenAction(
  token: string,
  id: string,
  context: OgMenuAssemblyContext,
): void {
  const { store, skipHeaderOnAutoSize } = context;
  switch (token) {
    case 'sortAscending':
      store.setSort(id, 'asc');
      break;
    case 'sortDescending':
      store.setSort(id, 'desc');
      break;
    case 'sortUnSort':
      store.setSort(id, null);
      break;
    case 'pinLeft':
      store.setColumnsPinned([id], 'left', 'columnMenu');
      break;
    case 'pinRight':
      store.setColumnsPinned([id], 'right', 'columnMenu');
      break;
    case 'clearPinned':
      store.setColumnsPinned([id], null, 'columnMenu');
      break;
    case 'autoSizeThis':
      store.autoSize([id], skipHeaderOnAutoSize);
      break;
    case 'autoSizeAll':
      store.autoSize(displayedOrder(store), skipHeaderOnAutoSize);
      break;
    case 'moveLeft':
      store.moveNeighbor(id, -1);
      break;
    case 'moveRight':
      store.moveNeighbor(id, 1);
      break;
    case 'columnChooser':
      context.openChooser(id);
      break;
    case 'resetColumns':
      store.resetColumnState('columnMenu');
      break;
    default:
      // Unknown tokens are dropped by the engine; nothing reaches here.
      break;
  }
}

export function buildMenuRequest(
  id: string,
  anchor: HTMLElement,
  restoreTarget: HTMLElement,
  context: OgMenuAssemblyContext,
): BuiltMenuRequest | undefined {
  const { store, dialect } = context;
  const seed = store.getSeed(id);
  const column = store.getRef(id);
  if (!seed || !column) return undefined;
  const edges = store.zoneEdges(id);
  const sort = store.getSorting().find(item => item.id === id);
  const menuState: OgColumnMenuState = {
    sort: sort ? (sort.desc ? 'desc' : 'asc') : null,
    pinned: store.getPinnedOf(id) ?? null,
    sortable: seed.sortable,
    movable: seed.movable,
    pinnable: seed.pinnable !== false,
    canAutoSizeThis: seed.autoSize,
    isFirst: edges.isFirst,
    isLast: edges.isLast,
  };
  const callbackParams: OgMenuCallbackParams = {
    column,
    def: seed.def,
    defaultItems: buildDefaultTokens(menuState),
  };
  const rawItems = dialect.resolveRawItems(seed, callbackParams);
  const items = resolveOgColumnMenu({
    // undefined (no custom list) falls back to defaults inside the engine;
    // an explicit empty array resolves to zero items and opens no menu.
    items: rawItems && !menuState.movable ? omitImmovableMoves(rawItems) : rawItems,
    state: menuState,
  });
  // Unknown-token lists still open the empty surface in v37; empty and
  // separator-only lists are silent no-ops.
  if (!items.length && (!rawItems || rawItems.length === 0
    || rawItems.every(item => item === 'separator'))) return undefined;
  const onActivate = (item: OgResolvedMenuItem): void => {
    if (item.kind === 'token' && item.token) {
      tokenAction(item.token, id, context);
      return;
    }
    item.custom?.action?.();
  };
  return { kind: 'menu', anchor, restoreTarget, columnId: id, items, onActivate };
}
