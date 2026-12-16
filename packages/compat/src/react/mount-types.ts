import type { CompatGridApi, CompatGridOptions } from '../types';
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
) => MountResult;

// The React 18/19 client path commits synchronously; its concrete signature
// narrows MountResult so callers and tests see MountedRoot | null directly.
export type ClientMountGrid = (
  element: HTMLElement,
  options: CompatGridOptions,
  bridge: CompatGridBridge,
  guard: MountGuard,
  api: CompatGridApi,
) => MountedRoot | null;
