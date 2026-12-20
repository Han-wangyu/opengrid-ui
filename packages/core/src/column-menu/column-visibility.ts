import type { OgLeafSeed } from './column-seed';

export interface OgVisibilityUpdate {
  id: string;
  visible: boolean;
}

interface OgVisibilityReader {
  has(id: string): boolean;
  getHidden(): ReadonlySet<string>;
}

export function definitionVisibilityUpdates(
  seeds: readonly OgLeafSeed[],
  previous: ReadonlySet<string>,
): OgVisibilityUpdate[] {
  const updates: OgVisibilityUpdate[] = [];
  for (const seed of seeds) {
    if (previous.has(seed.id) && seed.definitionHidden !== undefined) {
      updates.push({ id: seed.id, visible: !seed.definitionHidden });
    }
  }
  return updates;
}

export function resolveVisibilityChanges(
  reader: OgVisibilityReader,
  updates: readonly OgVisibilityUpdate[],
): { ids: string[]; visible: boolean | undefined } {
  const desired = new Map<string, boolean>();
  for (const update of updates) desired.set(update.id, update.visible);
  const hidden = reader.getHidden();
  const changed = [...desired].filter(([id, visible]) =>
    reader.has(id) && hidden.has(id) === visible);
  const directions = new Set(changed.map(([, visible]) => visible));
  return {
    ids: changed.map(([id]) => id),
    visible: directions.size === 1 ? [...directions][0] : undefined,
  };
}
