import { createGridWith, defineOptions } from '../create-grid';
import { mountLegacyGrid } from '../react-host/mount-legacy';
import type { CompatGridOptions, CompatGridApi, CompatRow } from '../types';

// React 17 entry. Kept separate so the default package never pulls in
// react-dom/client, which does not exist on React 17 hosts. Published as a
// directory index so legacy node10 module resolution (TS 4.9) finds the
// subpath without reading the package exports map. The relative mount import
// bundles the legacy presenter (never the client one): re-exporting the
// react-host barrel would re-introduce react-dom/client into React 17 bundles.
export function createGrid<T = CompatRow>(element: HTMLElement, options: CompatGridOptions<T>): CompatGridApi {
  return createGridWith(mountLegacyGrid, element, options);
}

export { defineOptions };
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
