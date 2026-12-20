import React from 'react';
import { CompatGrid } from './compat-grid';
import type { MountGrid, MountedRoot } from './mount-types';

interface ReactDomLegacy {
  version?: string;
  render(element: React.ReactElement, container: Element): unknown;
  unmountComponentAtNode(container: Element): boolean;
}

interface ReactDomNamespace {
  default?: ReactDomLegacy;
}

// React 17 mount path, exposed through the @opengrid-ui/compat/react17
// subpath so the default entry never statically references the removed
// react-dom/client entry on legacy hosts. CJS ESM interop may wrap the
// module under `default`.
export const mountLegacyGrid: MountGrid = async (element, options, bridge, guard, api, find) => {
  if (guard.isDestroyed()) return null;
  const namespace = (await import('react-dom')) as ReactDomNamespace & ReactDomLegacy;
  const reactDom = namespace.default ?? namespace;
  if (guard.isDestroyed()) return null;
  // Mirror the createRoot path: a synchronous render failure has to release
  // the container it partially mounted into, otherwise a retry on the same
  // element collides with the stale fiber.
  try {
    reactDom.render(React.createElement(CompatGrid, { options, bridge, api, find }), element);
  } catch (error) {
    try {
      reactDom.unmountComponentAtNode(element);
    } catch {
      // discard: the primary error is rethrown below
    }
    throw error;
  }
  const mounted: MountedRoot = {
    unmount: () => {
      reactDom.unmountComponentAtNode(element);
    },
  };
  return mounted;
};
