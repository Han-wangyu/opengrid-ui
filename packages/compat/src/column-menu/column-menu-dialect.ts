import type { OgMenuItemInput } from '@opengrid-ui/core';
import type {
  OgMenuDialect,
  OgMenuCallbackParams,
  OgPopupOptions,
  OgPostProcessInput,
} from '@opengrid-ui/core/column-menu';
import type { CompatColDef, CompatGridApi, CompatGridOptions } from '../types';
import { wrapColumnRef } from './column-ref-v37';

function withActionParams(
  items: OgMenuItemInput[],
  getParams: () => Record<string, unknown>,
): OgMenuItemInput[] {
  return items.map((item) => {
    if (typeof item === 'string') return item;
    const action = item.action as unknown as ((params: unknown) => void) | undefined;
    const subMenu = item.subMenu ? withActionParams(item.subMenu, getParams) : undefined;
    if (!action && !subMenu) return item;
    return {
      ...item,
      ...(action ? { action: () => action(getParams()) } : {}),
      ...(subMenu ? { subMenu } : {}),
    };
  });
}

function customItems(
  value: unknown,
  params: unknown,
  getParams: () => Record<string, unknown>,
): OgMenuItemInput[] {
  const list = typeof value === 'function' ? value(params) : value;
  return Array.isArray(list)
    ? withActionParams(list as OgMenuItemInput[], getParams)
    : [];
}

// Precedence observed on the host grid: per-column columnMenuItems, then the
// grid getColumnMenuItems callback, then the legacy mainMenuItems/callback,
// then the built-in default token list (signaled by undefined here).
export function createMenuDialect(
  options: () => CompatGridOptions,
  api: CompatGridApi,
): OgMenuDialect {
  return {
    resolveRawItems(seed, params: OgMenuCallbackParams): OgMenuItemInput[] | undefined {
      const def = seed.def as CompatColDef;
      const live = options();
      const hostParams = {
        column: wrapColumnRef(params.column),
        colDef: def,
        defaultItems: params.defaultItems,
        source: 'columnMenu' as const,
        api,
        context: live.context,
      };
      const { colDef: _colDef, ...defParams } = { ...hostParams, columnGroup: null };
      const actionParams = (): Record<string, unknown> => ({
        api,
        column: hostParams.column,
        columnGroup: null,
        context: options().context,
        node: null,
        value: undefined,
      });
      const resolve = (value: unknown, callbackParams: unknown = hostParams) =>
        customItems(value, callbackParams, actionParams);
      if (def.columnMenuItems !== undefined) return resolve(def.columnMenuItems, defParams);
      if (live.getColumnMenuItems !== undefined) return resolve(live.getColumnMenuItems);
      if (def.mainMenuItems !== undefined) return resolve(def.mainMenuItems, defParams);
      if (live.getMainMenuItems !== undefined) return resolve(live.getMainMenuItems);
      return undefined;
    },
  };
}

export function readPopupOptions(live: CompatGridOptions): OgPopupOptions {
  const parent = live.popupParent;
  return {
    ...(parent instanceof HTMLElement ? { popupParent: parent } : {}),
    buttonAlwaysVisible: live.suppressMenuHide !== false,
    headerContextMenuSuppressed: live.suppressHeaderContextMenu === true,
    scrollLockWhenOpen: live.suppressScrollWhenPopupsAreOpen === true,
    autoSizePadding: typeof live.autoSizePadding === 'number' ? live.autoSizePadding : 20,
    skipHeaderOnAutoSize: live.skipHeaderOnAutoSize === true,
  };
}

export function createPostProcess(
  options: () => CompatGridOptions,
  api: CompatGridApi,
): (input: OgPostProcessInput) => void {
  return (input) => {
    const callback = options().postProcessPopup;
    if (typeof callback !== 'function') return;
    // Key set mirrors the 37.0.0 envelope exactly, including the keys whose
    // value is undefined: rowNode/tooltipLocation/tooltipPosition are part of
    // the shared popup params shape but never apply to column surfaces.
    callback({
      type: input.kind === 'menu' ? 'columnMenu' : input.kind === 'subMenu' ? 'subMenu' : 'columnChooser',
      ePopup: input.element,
      eventSource: input.eventSource,
      mouseEvent: input.kind === 'menu' ? (input.mouseEvent ?? null) : input.mouseEvent,
      rowNode: input.kind === 'subMenu' ? null : undefined,
      tooltipLocation: undefined,
      tooltipPosition: undefined,
      column: input.column ? wrapColumnRef(input.column) : null,
      api,
      context: options().context,
    });
  };
}
