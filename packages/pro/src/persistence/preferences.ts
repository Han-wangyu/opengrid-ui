import type { QueryPatch } from '../query/contract';

export type Density = 'compact' | 'normal' | 'comfortable';

export interface ColumnPreferences {
  columnVisibility: Readonly<Record<string, boolean>>;
  columnOrder: readonly string[];
  columnPinning: { left: readonly string[]; right: readonly string[] };
  columnSizing: Readonly<Record<string, number>>;
  density: Density;
}

export interface PreferenceStorage {
  get(key: string): Promise<Partial<ColumnPreferences> | null> | Partial<ColumnPreferences> | null;
  set(key: string, value: ColumnPreferences): Promise<void> | void;
}

export interface PersistenceOptions {
  key: string;
  storage?: PreferenceStorage;
  onError?(error: unknown): void;
  restoreQuery?(key: string): Promise<QueryPatch | null>;
  queryRestoreTimeoutMs?: number;
}

export const emptyPreferences: ColumnPreferences = {
  columnVisibility: {}, columnOrder: [], columnPinning: { left: [], right: [] }, columnSizing: {}, density: 'normal',
};

export function localPreferenceStorage(storage: Storage = localStorage): PreferenceStorage {
  return {
    get(key) {
      const value = storage.getItem(key);
      return value ? JSON.parse(value) as Partial<ColumnPreferences> : null;
    },
    set(key, value) { storage.setItem(key, JSON.stringify(value)); },
  };
}
