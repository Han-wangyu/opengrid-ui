import type { GridHandle } from '@opengrid-ui/core';
import { createGridApi, type ApiContext } from './api/grid-api';
import { mountGrid, type MountedRoot } from './react/mount';
import type { CompatGridApi, CompatGridOptions, CompatRow } from './types';

let gridSequence = 0;

export function createGrid(element: HTMLElement, options: CompatGridOptions): CompatGridApi {
  let handle: GridHandle<CompatRow> | null = null;
  let root: MountedRoot | null = null;
  let destroyed = false;

  const context: ApiContext = {
    gridId: `og-compat-${gridSequence += 1}`,
    getHandle: () => handle,
    isDestroyed: () => destroyed,
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      root?.unmount();
    },
  };
  const api = createGridApi(context);
  const bridge = { setHandle: (instance: GridHandle<CompatRow> | null) => { handle = instance; } };

  mountGrid(element, options, bridge).then((mounted) => {
    root = mounted;
    if (destroyed) mounted.unmount();
  }).catch((error: unknown) => {
    console.error('[opengrid/compat] failed to mount grid', error);
  });

  return api;
}

export type {
  CompatColDef, CompatGridApi, CompatGridOptions, CompatHeightParams, CompatRow, CompatRowIdParams,
} from './types';
export { emittedDiagnostics, resetDiagnostics } from './diagnostics';
