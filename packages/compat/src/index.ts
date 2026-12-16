import { createGridWith, defineOptions } from './create-grid';
import { mountClientGrid } from './react/mount-client';
import type { CompatGridOptions, CompatGridApi, CompatRow } from './types';

// Default entry: React 18/19 host. React 17 hosts use
// @opengrid-ui/compat/react17 instead.
export function createGrid<T = CompatRow>(element: HTMLElement, options: CompatGridOptions<T>): CompatGridApi {
  return createGridWith(mountClientGrid, element, options);
}

export { defineOptions };

export type {
  CompatColDef, CompatGridApi, CompatGridOptions, CompatHeightParams, CompatRow, CompatRowIdParams,
} from './types';
export { emittedDiagnostics, resetDiagnostics } from './diagnostics';
export { manifest } from './manifest';
