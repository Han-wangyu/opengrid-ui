// Compatibility dialect layer for the core column-menu feature. Everything
// host-specific lives behind this package subpath: column-definition seeding,
// host event names and payloads, menu-item option callbacks, popup
// post-processing, the v37 column/state structural shapes, the feature wiring
// factory and the grid-api method family. The generic machinery stays in
// @opengrid-ui/core/column-menu.
export {
  createColumnMenuHarness,
  createCompatColumnMenu,
  type ColumnMenuHarness,
  type CompatColumnMenu,
  type CompatColumnMenuParams,
} from './create-feature';
export {
  createColumnStateMethods,
  type ColumnMethodContext,
} from './column-state-api';
export {
  compatColumnSeeder,
  createCompatColumnSeeder,
  resolveCompatColKey,
  resolveCompatColKeys,
} from './column-seeder';
export { createColumnEventSink } from './column-event-sink';
export type { CompatEventSinkParams } from './column-event-sink';
export {
  createMenuDialect,
  createPostProcess,
  readPopupOptions,
} from './column-menu-dialect';
export { wrapColumnRef, wrapColumnRefs } from './column-ref-v37';
export type { CompatColumn } from './column-ref-v37';
export { toApplyRequest, toCompatState } from './column-state-shape';
export type { CompatColumnStateEntry } from './column-state-shape';
export { applyCompatMenu, type CompatMenuProjection } from './menu-props';
export type {
  OgColumnMenuFeature,
  OgColumnStateStore,
} from '@opengrid-ui/core/column-menu';
export {
  useCompatMenuBridge,
  type CompatMenuBridge,
  type CompatMenuHook,
  type CompatMenuWidthProps,
} from './react-bridge';
