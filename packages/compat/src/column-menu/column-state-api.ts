import { isRecord, type OgColumnStateStore } from '@opengrid-ui/core/column-menu';
import type { ColumnIdSession } from '../options/column-id';
import { revealAlign } from '../api/reveal-align';
import { resolveHeaderName } from '../options/header-name';
import { wrapColumnRef, wrapColumnRefs } from './column-ref-v37';
import {
  resolveCompatColKey,
  resolveCompatColKeys,
} from './column-seeder';
import { toApplyRequest, toCompatState } from './column-state-shape';
import {
  createColumnGroupIdRegistry,
  projectColumnDefs,
  type ColumnGroupIdRegistry,
} from './column-defs-projection';

export interface ColumnRevealContext {
  reveal(index: number | null, columnId?: string, rowPosition?: number, columnPosition?: number): void;
}

// Minimal bus surface the onSortChanged shorthand needs; the harness binds
// the real deferred bus lazily so the method bag can be built before the api.
export interface ColumnMethodBus {
  add(type: string, listener: (payload: unknown) => void): void;
}

// Structural subset of the host api context: the methods layer never touches
// the full context, so it stays decoupled from the main-entry bridge types.
export interface ColumnMethodContext {
  readonly state?: {
    controller(): OgColumnStateStore | null;
  } | undefined;
  readonly menu?: {
    showMenu(key: unknown): void;
    hideMenu(): void;
    showChooser(params?: unknown): void;
    hideChooser(): void;
  } | undefined;
  getDefs(): unknown;
  groupIds?: ColumnGroupIdRegistry | undefined;
  columnIds?: ColumnIdSession | undefined;
}

// Column menu/chooser token backing methods plus the state facade the popup
// surface reads. Missing controller post-destroy degrades to the same inert
// shape a missing feature module gives upstream.
export function createColumnStateMethods(
  context: ColumnMethodContext,
  bus: ColumnMethodBus,
  revealContext?: ColumnRevealContext,
): Record<string, (...args: unknown[]) => unknown> {
  const store = () => context.state?.controller() ?? null;
  const groupIds = context.groupIds ?? createColumnGroupIdRegistry();
  const columnIds = context.columnIds;
  const resolveKey = (key: unknown): string | undefined => {
    const id = resolveCompatColKey(key);
    const controller = store();
    if (key == null || id === undefined || !controller || controller.has(id)) return id;
    const matched = controller.resolveField(id);
    return typeof key === 'string' && id !== '' ? matched ?? id : id;
  };
  const normalizeKeys = (keys: unknown): unknown => {
    if (!Array.isArray(keys)) return keys;
    let changed = false;
    const mapped = keys.map((key) => {
      const id = resolveKey(key);
      if (typeof key !== 'string' || id === undefined || id === key) return key;
      changed = true;
      return id;
    });
    return changed ? mapped : keys;
  };
  const normalizeWidthEntries = (entries: unknown): unknown => {
    if (!Array.isArray(entries)) return entries;
    const mapped: unknown[] = [];
    for (const entry of entries) {
      if (!isRecord(entry) || entry.key === undefined) continue;
      const key = entry.key;
      const id = resolveKey(key);
      if (id === undefined) continue;
      if (entry.id === undefined) {
        mapped.push(key === id ? entry : { ...entry, key: id });
      } else {
        mapped.push({ ...entry, id });
      }
    }
    return mapped;
  };
  const refOf = (key: unknown) => {
    const id = resolveKey(key);
    const ref = id !== undefined ? store()?.getRef(id) ?? null : null;
    return ref ? wrapColumnRef(ref) : null;
  };
  const seedOf = (key: unknown) => {
    const id = resolveKey(key);
    return id !== undefined ? store()?.getSeed(id) : undefined;
  };
  const visibleRefs = (pin: 'left' | 'right' | null) => {
    const controller = store();
    return controller ? wrapColumnRefs(controller.getPinnedRefs(pin)) : [];
  };
  const getDefinitionColumns = () => {
    const controller = store();
    return controller ? wrapColumnRefs(controller.getLeafIds().map(id => controller.getRef(id)).filter(ref => ref !== null)) : [];
  };
  const getAllColumns = () => {
    const controller = store();
    return controller ? wrapColumnRefs(controller.getRefs(false)) : [];
  };
  const getDisplayedColumns = () => [
    ...visibleRefs('left'), ...visibleRefs(null), ...visibleRefs('right'),
  ];
  return {
    showColumnMenu: (key: unknown) => {
      const resolved = resolveKey(key); const controller = store();
      if (resolved !== undefined && controller?.has(resolved) && !controller.getHidden?.().has(resolved)) revealContext?.reveal(null, resolved);
      context.menu?.showMenu(typeof key === 'string' ? resolved : key);
    },
    hidePopupMenu: () => context.menu?.hideMenu(),
    showColumnChooser: (params: unknown) => context.menu?.showChooser(params),
    hideColumnChooser: () => context.menu?.hideChooser(),
    moveColumns: (keys: unknown, toIndex: unknown) =>
      store()?.moveColumns(normalizeKeys(keys), toIndex),
    moveColumnByIndex: (from: unknown, to: unknown) =>
      store()?.moveColumnByIndex(from, to),
    autoSizeColumns: (keys: unknown, skipHeader: unknown) => {
      const values = Array.isArray(keys) ? keys.filter((key) => {
        if (key !== '') return true;
        resolveKey(key);
        return false;
      }) : keys;
      const ids = resolveCompatColKeys(normalizeKeys(values));
      store()?.autoSize(ids, skipHeader === true, 'autosizeColumns');
    },
    autoSizeAllColumns: (skipHeader: unknown) => {
      const ids = getDisplayedColumns().map(column => column.getColId());
      store()?.autoSize(ids, skipHeader === true, 'autosizeColumns');
    },
    setColumnsVisible: (keys: unknown, visible: unknown) =>
      store()?.setColumnsVisible(normalizeKeys(keys), visible === true),
    setColumnsPinned: (keys: unknown, pinned: unknown) => {
      const values = Array.isArray(keys) ? keys.filter(key => key !== '') : keys;
      store()?.setColumnsPinned(normalizeKeys(values), pinned);
    },
    setColumnWidths: (entries: unknown, finished?: unknown, source?: unknown) => {
      const normalized = normalizeWidthEntries(entries);
      if (finished === undefined && source === undefined) return store()?.setColumnWidths(normalized);
      const resolvedSource = typeof source === 'string' ? source : 'api';
      return store()?.setColumnWidths(normalized, resolvedSource, false, finished !== false,
        resolvedSource === 'api' ? undefined : []);
    },
    applyColumnState: (params: unknown): boolean =>
      store()?.applyColumnState(toApplyRequest(params)) ?? false,
    resetColumnState: () => store()?.resetColumnState(),
    getColumnState: () => {
      const controller = store();
      return controller ? toCompatState(controller.getColumnState()) : [];
    },
    getColumn: refOf,
    getColumns: getDefinitionColumns,
    getAllGridColumns: getAllColumns,
    getAllDisplayedColumns: getDisplayedColumns,
    getAllDisplayedVirtualColumns: () => [
      ...visibleRefs(null), ...visibleRefs('left'), ...visibleRefs('right'),
    ],
    getColumnDef: (key: unknown) => seedOf(key)?.def ?? null,
    getColumnDefs: () => {
      const controller = store();
      const defs = context.getDefs();
      if (!controller) return defs;
      const states = new Map(controller.getColumnState().map(entry => [entry.id, entry]));
      const leafDefs = new Map<string, unknown>();
      for (const id of controller.getLeafIds()) leafDefs.set(id, controller.getSeed(id)?.def);
      return projectColumnDefs(defs, controller.getOrder(), states, groupIds, leafDefs, columnIds, false);
    },
    getDisplayNameForColumn: (key: unknown) => {
      if (key === '' || key === null || key === undefined) return '';
      if (isRecord(key) && typeof key.getColDef === 'function') {
        const def = key.getColDef();
        if (isRecord(def)) return resolveHeaderName(def);
      }
      return seedOf(key)?.label ?? resolveCompatColKey(key);
    },
    ensureColumnVisible: (key: unknown, position?: unknown) =>
      revealContext?.reveal(null, resolveKey(key), undefined, revealAlign(position)),
    isPinning: () => store()?.hasPinning() ?? false,
    isPinningLeft: () => store()?.hasPinning('left') ?? false,
    isPinningRight: () => store()?.hasPinning('right') ?? false,
    getDisplayedLeftColumns: () => visibleRefs('left'),
    getDisplayedRightColumns: () => visibleRefs('right'),
    getDisplayedCenterColumns: () => visibleRefs(null),
    // Legacy event-callback shorthand: registers the listener on the matching
    // deferred bus channel exactly like the upstream on* registration methods.
    onSortChanged: (listener: unknown) => {
      if (typeof listener === 'function') {
        bus.add('sortChanged', listener as (payload: unknown) => void);
      }
    },
  };
}
