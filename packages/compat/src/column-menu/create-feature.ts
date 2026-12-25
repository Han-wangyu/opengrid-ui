import {
  OgColumnMenuFeature,
  OgColumnStateStore,
} from '@opengrid-ui/core/column-menu';
import type {
  CompatGridApi,
  CompatGridOptions,
  EmitGridEvent,
} from '../types';
import { createColumnEventSink } from './column-event-sink';
import {
  createMenuDialect,
  createPostProcess,
  readPopupOptions,
} from './column-menu-dialect';
import {
  createColumnStateMethods,
  type ColumnMethodBus,
  type ColumnRevealContext,
} from './column-state-api';
import { compatColumnSeeder, createCompatColumnSeeder } from './column-seeder';
import type { OgColumnSeeder } from '@opengrid-ui/core/column-menu';
import {
  resolveEffectiveColumnDefs,
  snapshotColumnDefs,
} from '../options/effective-defs';
import { createColumnIdSession, type ColumnIdSession } from '../options/column-id';
import {
  createColumnGroupIdRegistry,
  projectColumnDefs,
} from './column-defs-projection';

export interface CompatColumnMenuParams {
  api: CompatGridApi;
  liveOptions(): CompatGridOptions;
  readDefs?: (() => unknown) | undefined;
  emit: EmitGridEvent;
  emitOption: (type: string, payload: Record<string, unknown>) => void;
  seeder?: OgColumnSeeder | undefined;
}

export interface CompatColumnMenu {
  readonly store: OgColumnStateStore;
  readonly feature: OgColumnMenuFeature;
  teardown(): void;
}

export interface CompatMenuBridgeFields {
  state: OgColumnStateStore;
  menu: OgColumnMenuFeature;
  columnIds: ColumnIdSession;
}

export interface ColumnMenuHarness {
  readonly columnIds: ColumnIdSession;
  install(
    api: CompatGridApi,
    liveOptions: () => CompatGridOptions,
    emit: EmitGridEvent,
    emitOption: (type: string, payload: Record<string, unknown>) => void,
    registerTeardown: (fn: () => void) => void,
  ): CompatMenuBridgeFields;
  dismiss(): void;
  apiMethods(bus: ColumnMethodBus, revealContext?: ColumnRevealContext): Record<string, (...args: unknown[]) => unknown>;
  isColumnHidden(colId: string): boolean | undefined;
  wrapCommit<T extends {
    columnDefs?: unknown;
    defaultColDef?: unknown;
    defaultColGroupDef?: unknown;
  }>(
    handler: (next: T, modelKeys: readonly string[]) => void,
  ): (next: T, modelKeys: readonly string[], rawNext?: T) => void;
}

// Mutable holder so api methods can be wired before the feature factory runs
// (the factory needs the api, which is built from the same context).
export function createColumnMenuHarness(
  readOptions: () => CompatGridOptions,
): ColumnMenuHarness {
  let current: CompatColumnMenu | null = null;
  let committedDefs: unknown;
  let committedGroupDefault: unknown;
  let hasCommittedDefs = false;
  const groupIds = createColumnGroupIdRegistry();
  const columnIds = createColumnIdSession();
  const seeder = createCompatColumnSeeder(columnIds, false);
  const readCommittedDefs = (): unknown => hasCommittedDefs
    ? committedDefs
    : resolveEffectiveColumnDefs(readOptions()) ?? readOptions().columnDefs;
  const state = { controller: () => current?.store ?? null };
  const menu = {
    showMenu: (key: unknown) => current?.feature.showMenu(key),
    hideMenu: () => current?.feature.hideMenu(),
    showChooser: (params?: unknown) => current?.feature.showChooser(params),
    hideChooser: () => current?.feature.hideChooser(),
    dismiss: () => current?.feature.dismissPopup(),
  };
  return {
    columnIds,
    install(api, liveOptions, emit, emitOption, registerTeardown) {
      const options = liveOptions();
      const initialDefs = resolveEffectiveColumnDefs(options) ?? options.columnDefs;
      committedDefs = snapshotColumnDefs(initialDefs);
      committedGroupDefault = options.defaultColGroupDef;
      hasCommittedDefs = true;
      const active = createCompatColumnMenu({
        api, liveOptions, emit, emitOption, readDefs: readCommittedDefs, seeder,
      });
      current = active;
      projectColumnDefs(committedDefs, active.store.getOrder(), new Map(), groupIds, new Map(), columnIds);
      registerTeardown(() => active.teardown());
      return { state: active.store, menu: active.feature, columnIds };
    },
    dismiss: () => menu.dismiss(),
    isColumnHidden: (colId) => current?.store.getHidden().has(colId),
    apiMethods: (bus, revealContext) => createColumnStateMethods({
      state, menu, groupIds, columnIds,
      getDefs: readCommittedDefs,
    }, bus, revealContext),
    wrapCommit: handler => (next, modelKeys, rawNext) => {
      if (modelKeys.includes('columnDefs')
        || modelKeys.includes('defaultColDef')
        || modelKeys.includes('defaultColGroupDef')) {
        if (Array.isArray(next.columnDefs) && next.columnDefs.length === 0) {
          groupIds.reset();
          columnIds.reset();
        }
        const request = current?.feature.popup.getRequest();
        const menuColumnId = request?.kind === 'menu' ? request.columnId : null;
        const dismissRemovedMenu = current !== null && menuColumnId !== null
          && current.store.has(menuColumnId) && !current.store.getHidden().has(menuColumnId);
        const retainedUndefined = rawNext !== undefined && rawNext.columnDefs === undefined
          && next.columnDefs !== undefined && !modelKeys.includes('defaultColDef')
          && !modelKeys.includes('defaultColGroupDef');
        const promoteGroup = retainedUndefined
          && next.defaultColGroupDef !== committedGroupDefault;
        if (!retainedUndefined || promoteGroup) {
          const effectiveDefs = resolveEffectiveColumnDefs(next as CompatGridOptions);
          const nextDefs = effectiveDefs ?? next.columnDefs;
          committedDefs = snapshotColumnDefs(nextDefs);
          committedGroupDefault = next.defaultColGroupDef;
          hasCommittedDefs = true;
          if (!promoteGroup) current?.store.sync(committedDefs, modelKeys.includes('columnDefs'));
          if (current) {
            projectColumnDefs(committedDefs, current.store.getOrder(), new Map(), groupIds, new Map(), columnIds);
          }
        }
        if (current && menuColumnId !== null && dismissRemovedMenu && !current.store.has(menuColumnId)) {
          current.feature.dismissPopup();
        }
      }
      handler(next, modelKeys);
    },
  };
}

// One wiring point for the whole dialect feature: event translation, the
// neutral state store and the popup feature are constructed here so the main
// entry keeps no dialect vocabulary.
export function createCompatColumnMenu(
  params: CompatColumnMenuParams,
): CompatColumnMenu {
  const { api, liveOptions } = params;
  const seeder = params.seeder ?? compatColumnSeeder;
  const readDefs = params.readDefs
    ?? (() => resolveEffectiveColumnDefs(liveOptions()));
  const sink = createColumnEventSink({
    api,
    options: liveOptions,
    emit: params.emit,
    emitOption: params.emitOption,
  });
  const postProcess = createPostProcess(liveOptions, api);
  let feature: OgColumnMenuFeature | null = null;
  const store = new OgColumnStateStore({
    readDefs,
    gridSortingOrder: () => liveOptions().sortingOrder,
    seeder,
    sink,
    measure: (ids, skipHeader) => feature?.measure(ids, skipHeader),
  });
  feature = new OgColumnMenuFeature({
    store,
    seeder,
    readDefs,
    readOptions: () => readPopupOptions(liveOptions()),
    menuDialect: createMenuDialect(liveOptions, api),
    sink,
    postProcess,
  });
  const active = feature;
  return {
    store,
    feature,
    teardown: () => {
      // dismissPopup covers both menus and choosers so an open chooser cannot
      // leave its scroll-lock wheel listener attached after destroy.
      active.dismissPopup();
      active.attachRoot(null);
    },
  };
}
