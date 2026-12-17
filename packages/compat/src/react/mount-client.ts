import React from 'react';
// The workspace pins @types/react-dom@17, which predates the react-dom/client
// entry; react-dom 18/19 hosts ship it at runtime. Hosts with newer types see
// an unused @ts-ignore, which is itself permitted.
// @ts-ignore react-dom/client type declarations require @types/react-dom >= 18
import { createRoot as createRootImpl } from 'react-dom/client';
import { CompatGrid } from './compat-grid';
import type { ClientMountGrid } from './mount-types';

interface ClientRoot {
  render(element: React.ReactElement): void;
  unmount(): void;
}

const createRoot = createRootImpl as (container: Element | DocumentFragment) => ClientRoot;

// React 18+ mount path. The react-dom/client specifier is a literal so host
// bundlers can statically resolve and code-split it; a variable specifier
// would survive as a bare runtime import that browsers cannot resolve.
// Synchronous on purpose: createRoot/render commit on the current turn, so a
// caller doing create -> destroy -> create on the same element never has a
// late microtask unmount the second grid.
export const mountClientGrid: ClientMountGrid = (element, options, bridge, guard, api, find) => {
  if (guard.isDestroyed()) return null;
  const root = createRoot(element);
  if (guard.isDestroyed()) {
    root.unmount();
    return null;
  }
  // A synchronous render failure must release the root just created:
  // otherwise the container keeps a half-initialized fiber and a later
  // createRoot on the same element hits React's double-root warning.
  try {
    root.render(React.createElement(CompatGrid, { options, bridge, api, find }));
  } catch (error) {
    // A cleanup failure must not mask the render failure that triggered it.
    try {
      root.unmount();
    } catch {
      // discard: the primary error is rethrown below
    }
    throw error;
  }
  return {
    unmount: () => root.unmount(),
  };
};
