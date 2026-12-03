import { useSyncExternalStoreWithSelector } from 'use-sync-external-store/shim/with-selector';
import type { ExternalStore } from '../engine/store';

export function useGridStore<T, U>(store: ExternalStore<T>, select: (snapshot: T) => U): U {
  return useSyncExternalStoreWithSelector(store.subscribe, store.getSnapshot, store.getSnapshot, select);
}
