// The pure find text and container algorithms live in the core engine; this
// facade re-exports them so the compat find modules keep their local import
// graph while the implementation (and its size cost) ships from core.
export {
  defaultCaseFormat,
  isMissing,
  toStringValue,
  countMatches,
  jsonEquals,
  createContainers,
  containerFor,
  rowIndexOf,
  rebuildRowIndex,
  countContainerMatches,
  isSameFindModel,
  containerOffset,
  splitFindParts,
} from '@opengrid-ui/core';
export type { ContainerState } from '@opengrid-ui/core';
