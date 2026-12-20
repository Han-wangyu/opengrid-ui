import type { FindController } from '../find/find-controller';
import type { CompatGridApi, CompatGridOptions, CompatRow } from '../types';
import type { CompatGridBridge } from './compat-grid';

export interface MountedRoot {
  unmount(): void;
}

export interface MountGuard {
  isDestroyed(): boolean;
}

export type MountResult = MountedRoot | null | Promise<MountedRoot | null>;

export type MountGrid = (
  element: HTMLElement,
  options: CompatGridOptions,
  bridge: CompatGridBridge,
  guard: MountGuard,
  api: CompatGridApi,
  find?: FindController<CompatRow>,
) => MountResult;

// The React 18/19 client path commits synchronously; its concrete signature
// narrows MountResult so callers and tests see MountedRoot | null directly.
export type ClientMountGrid = (
  element: HTMLElement,
  options: CompatGridOptions,
  bridge: CompatGridBridge,
  guard: MountGuard,
  api: CompatGridApi,
  find?: FindController<CompatRow>,
) => MountedRoot | null;
