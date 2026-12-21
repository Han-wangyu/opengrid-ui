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
import { createColumnStateMethods, type ColumnMethodBus } from './column-state-api';
import { compatColumnSeeder } from './column-seeder';
import { resolveEffectiveColumnDefs } from '../options/effective-defs';
import {
  createColumnGroupIdRegistry,
  projectColumnDefs,
} from './column-defs-projection';

export interface CompatColumnMenuParams {
  api: CompatGridApi;
  liveOptions(): CompatGridOptions;
  emit: EmitGridEvent;
  emitOption: (type: string, payload: Record<string, unknown>) => void;
}

export interface CompatColumnMenu {
  readonly store: OgColumnStateStore;
  readonly feature: OgColumnMenuFeature;
  teardown(): void;
}

export interface CompatMenuBridgeFields {
  state: OgColumnStateStore;
  menu: OgColumnMenuFeature;
}

export interface ColumnMenuHarness {
  install(
    api: CompatGridApi,
    liveOptions: () => CompatGridOptions,
    emit: EmitGridEvent,
    emitOption: (type: string, payload: Record<string, unknown>) => void,
    registerTeardown: (fn: () => void) => void,
  ): CompatMenuBridgeFields;
  dismiss(): void;
  apiMethods(bus: ColumnMethodBus): Record<string, (...args: unknown[]) => unknown>;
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
  const groupIds = createColumnGroupIdRegistry();
  const state = { controller: () => current?.store ?? null };
  const menu = {
    showMenu: (key: unknown) => current?.feature.showMenu(key),
    hideMenu: () => current?.feature.hideMenu(),
    showChooser: (params?: unknown) => current?.feature.showChooser(params),
    hideChooser: () => current?.feature.hideChooser(),
    dismiss: () => current?.feature.dismissPopup(),
  };
  return {
    install(api, liveOptions, emit, emitOption, registerTeardown) {
      const active = createCompatColumnMenu({ api, liveOptions, emit, emitOption });
      current = active;
      registerTeardown(() => active.teardown());
      return { state: active.store, menu: active.feature };
    },
    dismiss: () => menu.dismiss(),
    apiMethods: bus => createColumnStateMethods({
      state, menu, groupIds,
      getDefs: () => resolveEffectiveColumnDefs(readOptions()) ?? null,
    }, bus),
    wrapCommit: handler => (next, modelKeys, rawNext) => {
      if (modelKeys.includes('columnDefs')
        || modelKeys.includes('defaultColDef')
        || modelKeys.includes('defaultColGroupDef')) {
        if (Array.isArray(next.columnDefs) && next.columnDefs.length === 0) groupIds.reset();
        const request = current?.feature.popup.getRequest();
        const menuColumnId = request?.kind === 'menu' ? request.columnId : null;
        const dismissRemovedMenu = current !== null && menuColumnId !== null
          && current.store.has(menuColumnId) && !current.store.getHidden().has(menuColumnId);
        const retainedUndefined = rawNext !== undefined && rawNext.columnDefs === undefined
          && next.columnDefs !== undefined && !modelKeys.includes('defaultColDef');
        if (!retainedUndefined) {
          const effectiveDefs = resolveEffectiveColumnDefs(next as CompatGridOptions);
          current?.store.sync(effectiveDefs ?? next.columnDefs);
          if (current) {
            projectColumnDefs(effectiveDefs, current.store.getOrder(), new Map(), groupIds);
          }
        }
        if (current && menuColumnId && dismissRemovedMenu && !current.store.has(menuColumnId)) {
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
  const sink = createColumnEventSink({
    api,
    options: liveOptions,
    emit: params.emit,
    emitOption: params.emitOption,
  });
  const postProcess = createPostProcess(liveOptions, api);
  let feature: OgColumnMenuFeature | null = null;
  const store = new OgColumnStateStore({
    readDefs: () => resolveEffectiveColumnDefs(liveOptions()),
    gridSortingOrder: () => liveOptions().sortingOrder,
    seeder: compatColumnSeeder,
    sink,
    measure: (ids, skipHeader) => feature?.measure(ids, skipHeader),
  });
  feature = new OgColumnMenuFeature({
    store,
    seeder: compatColumnSeeder,
    readDefs: () => resolveEffectiveColumnDefs(liveOptions()),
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
