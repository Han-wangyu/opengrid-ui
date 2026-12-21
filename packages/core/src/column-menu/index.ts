// Column-menu feature subpath. Popups, chooser, controller, state store and
// menu assembly live here so grids that never open a menu do not pay for them
// in the main bundle. Menu/chooser engines remain in the main engine barrel
// because they are pure, dependency-free resolution logic shared by headless
// callers. The dialect interfaces (seeder, sinks, menu dialect) let a host
// adapt its own column-definition and event vocabulary without feature code
// learning any host identifiers.
export { OgPopupController } from './popup-controller';
export type {
  OgChooserParams,
  OgChooserRequest,
  OgMenuRequest,
  OgPopupRequest,
  OgChooserRow,
} from './popup-controller';
export { OgPopupLayer } from './popup-layer';
export type { OgPopupLayerProps } from './popup-layer';
export { OgMenuPopup } from './menu-popup';
export type { OgMenuPopupProps } from './menu-popup';
export { OgColumnChooser, OG_DEFAULT_CHOOSER_LABELS } from './chooser';
export type { OgColumnChooserProps, OgChooserLabels } from './chooser';
export { POPUP_STYLE_CSS, ensurePopupStyles } from './popup-style';
export {
  DEFAULT_WIDTH,
  MAX_WIDTH,
  MIN_WIDTH,
  buildBaseline,
  buildStateSnapshot,
  clampWidth,
  reorderToFront,
} from './column-state-baseline';
export type {
  OgApplyStateRequest,
  OgBaseline,
  OgSnapshotReader,
  OgStateEntry,
  OgStateRequestEntry,
} from './column-state-baseline';
export { applyStateRule } from './column-state-apply';
export type { OgStateApplier } from './column-state-apply';
export {
  resolveKeys,
  isRecord,
} from './column-seed';
export type { OgColumnSeeder, OgLeafSeed } from './column-seed';
export { createColumnRef } from './column-facade';
export type { OgColumnRef, OgFacadeReader } from './column-facade';
export { OgColumnStateStore } from './column-state-store';
export type { OgStateStoreParams } from './column-state-store';
export { projectStateToColumns } from './column-projection';
export type { OgProjectedState } from './column-projection';
export { measureColumnWidths } from './canvas-measure';
export type { OgMeasureInput } from './canvas-measure';
export { buildMenuRequest } from './menu-assembly';
export type {
  BuiltMenuRequest,
  OgMenuAssemblyContext,
  OgMenuCallbackParams,
  OgMenuDialect,
} from './menu-assembly';
export { OgColumnMenuFeature } from './menu-feature';
export type {
  OgMenuFeatureParams,
  OgPopupOptions,
  OgPostProcessInput,
  PopupKind,
} from './menu-feature';
export { advanceSorting, resolveSortingOrder } from './sort-cycle';
export type { OgSortAdvance } from './sort-cycle';
export type { OgEventSink, OgColumnEventKind, OgMenuEventKind } from './menu-events';
