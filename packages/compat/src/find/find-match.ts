// The pure find text and container algorithms live in the core engine; this
// facade re-exports the primitives the compat find engine still consumes so
// those modules keep their local import graph while the implementation (and
// its size cost) ships from core. Primitives used only by tests import core
// directly, so they never ride along in the published bundle.
export {
  defaultCaseFormat,
  isMissing,
  jsonEquals,
  createContainers,
  countContainerMatches,
  isSameFindModel,
} from '@opengrid-ui/core';
export type { ContainerState } from '@opengrid-ui/core';
