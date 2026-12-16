import React from 'react';
import type { CompatGridBridge } from './compat-grid';
import { CompatGrid } from './compat-grid';
import type { CompatGridOptions } from '../types';

export interface MountedRoot {
  unmount(): void;
}

interface ReactDomMain {
  version?: string;
  render(element: React.ReactElement, container: Element): unknown;
  unmountComponentAtNode(container: Element): boolean;
}

interface ReactDomClient {
  createRoot(container: Element): {
    render(element: React.ReactElement): void;
    unmount(): void;
  };
}

// The client subpath only exists in React 18+. A variable specifier keeps the
// import unresolvable at build time for React 17 hosts and unanalyzable by
// bundlers; the branch is never reached on React 17 anyway.
const CLIENT_SUBPATH = 'react-dom/client';

export async function mountGrid(
  element: HTMLElement,
  options: CompatGridOptions,
  bridge: CompatGridBridge,
): Promise<MountedRoot> {
  const reactDom = await import('react-dom') as unknown as ReactDomMain;
  const major = Number(String(reactDom.version ?? '18').split('.')[0]);
  const tree = React.createElement(CompatGrid, { options, bridge });

  if (major >= 18) {
    const client = await import(/* @vite-ignore */ CLIENT_SUBPATH) as ReactDomClient;
    const root = client.createRoot(element);
    root.render(tree);
    return { unmount: () => root.unmount() };
  }

  reactDom.render(tree, element);
  return { unmount: () => reactDom.unmountComponentAtNode(element) };
}
