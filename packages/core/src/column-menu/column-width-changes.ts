import {
  clampWidth, DEFAULT_WIDTH, MAX_WIDTH, MIN_WIDTH, normalizeDefinitionWidth,
} from './column-state-baseline';
import type { OgLeafSeed } from './column-seed';

interface OgWidthChanges {
  ids: string[];
  changed: Array<[string, number]>;
  mutated: boolean;
}

interface OgWidthChangeParams {
  onlyChanged: boolean;
  resolveKey(value: unknown): string | undefined;
  getSeed(id: string): OgLeafSeed | undefined;
  currentWidth(id: string): number;
}

// Direct width APIs emit even for unchanged or rejected requests; apply-state
// only includes accepted writes and stays silent when their final values match.
export function resolveWidthChanges(
  entries: unknown,
  params: OgWidthChangeParams,
): OgWidthChanges {
  const targets = new Map<string, number>();
  const ids: string[] = [];
  let rejected = false;
  let mutated = false;
  if (!Array.isArray(entries)) return { ids, changed: [], mutated };
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const idValue = record.id ?? record.key;
    const id = typeof idValue === 'string' ? idValue : params.resolveKey(idValue);
    const newWidth = params.onlyChanged ? record.width : record.newWidth;
    const seed = id !== undefined ? params.getSeed(id) : undefined;
    if (id === undefined || !seed) continue;
    if (params.onlyChanged && (newWidth === undefined || newWidth === null)) continue;
    const numericWidth = Number(newWidth);
    if (!params.onlyChanged) ids.push(id);
    const withinBounds = !Number.isNaN(numericWidth)
      && numericWidth >= (seed.minWidth ?? MIN_WIDTH)
      && numericWidth <= (seed.maxWidth ?? MAX_WIDTH);
    const width = params.onlyChanged
      ? clampWidth(seed, numericWidth)
      : withinBounds ? numericWidth : undefined;
    if (width === undefined) {
      if (!params.onlyChanged) rejected = true;
      continue;
    }
    if ((targets.get(id) ?? params.currentWidth(id)) !== width) mutated = true;
    targets.set(id, width);
  }
  if (rejected) return { ids, changed: [], mutated: false };
  const changed = [...targets].filter(([id, width]) => params.currentWidth(id) !== width);
  return { ids: params.onlyChanged ? changed.map(([id]) => id) : ids, changed, mutated };
}

export function normalizeAutoSizeWidths(
  measured: Record<string, number>,
  getSeed: (id: string) => OgLeafSeed | undefined,
): Array<{ id: string; newWidth: number }> {
  const entries: Array<{ id: string; newWidth: number }> = [];
  for (const [id, width] of Object.entries(measured)) {
    const seed = getSeed(id);
    if (seed) entries.push({ id, newWidth: normalizeDefinitionWidth(seed, width) });
  }
  return entries;
}

export function effectiveWidth(seed: OgLeafSeed | undefined, stored: number | undefined): number {
  if (stored !== undefined) return stored;
  return seed ? normalizeDefinitionWidth(seed, seed.width ?? DEFAULT_WIDTH) : DEFAULT_WIDTH;
}

export function reconcileDefinitionWidths(
  seeds: readonly OgLeafSeed[],
  previous: ReadonlyMap<string, OgLeafSeed>,
  stored: Map<string, number>,
  existing: ReadonlySet<string>,
): string[] {
  const changed: string[] = [];
  for (const seed of seeds) {
    if (!existing.has(seed.id)) continue;
    const current = stored.get(seed.id);
    const before = effectiveWidth(previous.get(seed.id), current);
    const target = seed.width !== undefined
      ? normalizeDefinitionWidth(seed, seed.width)
      : current !== undefined ? normalizeDefinitionWidth(seed, current) : effectiveWidth(seed, current);
    if (seed.width !== undefined || current !== undefined) stored.set(seed.id, target);
    if (before !== target) changed.push(seed.id);
  }
  return changed;
}
