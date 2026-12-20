import type { OgLeafSeed } from './column-seed';

// Neutral column reference handed back to host callers and the menu dialect.
// Dialect-specific method aliases are attached by the compatibility layer.
export interface OgColumnRef {
  getId(): string;
  getDef(): unknown;
  isVisible(): boolean;
  getPin(): 'left' | 'right' | null;
  getWidth(): number;
  getVisibleIndex(): number;
}

export interface OgFacadeReader {
  getSeed(id: string): OgLeafSeed | undefined;
  isHidden(id: string): boolean;
  getPin(id: string): 'left' | 'right' | undefined;
  getWidth(id: string): number;
  visibleIndex(id: string): number;
}

// Returns null for an unknown id so callers see the same inert null a missing
// column produces on the host surface.
export function createColumnRef(id: string, reader: OgFacadeReader): OgColumnRef | null {
  if (!reader.getSeed(id)) return null;
  return {
    getId: () => id,
    getDef: () => reader.getSeed(id)?.def,
    isVisible: () => !reader.isHidden(id),
    getPin: () => reader.getPin(id) ?? null,
    getWidth: () => reader.getWidth(id),
    getVisibleIndex: () => reader.visibleIndex(id),
  };
}
