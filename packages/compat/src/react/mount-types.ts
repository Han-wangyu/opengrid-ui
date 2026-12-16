import type { CompatGridApi, CompatGridOptions } from '../types';
import type { CompatGridBridge } from './compat-grid';

export interface MountedRoot {
  unmount(): void;
}

export interface MountGuard {
  isDestroyed(): boolean;
}

export type MountGrid = (
  element: HTMLElement,
  options: CompatGridOptions,
  bridge: CompatGridBridge,
  guard: MountGuard,
  api: CompatGridApi,
) => Promise<MountedRoot | null>;
