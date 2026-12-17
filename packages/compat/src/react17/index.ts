import { createGridWith, defineOptions } from '../create-grid';
import { mountLegacyGrid } from '../react/mount-legacy';
import type { CompatGridOptions, CompatGridApi, CompatRow } from '../types';

// React 17 entry. Kept separate so the default package never pulls in
// react-dom/client, which does not exist on React 17 hosts. Published as a
// directory index so legacy node10 module resolution (TS 4.9) finds the
// subpath without reading the package exports map. Every import here must
// stay mount-agnostic: re-exporting the default barrel would re-introduce
// the react-dom/client static import into React 17 bundles.
export function createGrid<T = CompatRow>(element: HTMLElement, options: CompatGridOptions<T>): CompatGridApi {
  return createGridWith(mountLegacyGrid, element, options);
}

export { defineOptions };
export { emittedDiagnostics, resetDiagnostics } from '../diagnostics';
export { manifest } from '../manifest';
export type {
  CompatColDef, CompatGetFindTextParams, CompatGridApi, CompatGridOptions, CompatHeightParams, CompatRow, CompatRowIdParams,
} from '../types';
export type {
  CompatFindChangedEvent,
  CompatFindColumn,
  CompatFindMatch,
  CompatFindNode,
  CompatFindOptions,
  CompatFindPart,
  CompatRowPinned,
} from '../find/find-types';
