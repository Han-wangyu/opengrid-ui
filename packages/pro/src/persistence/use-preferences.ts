import { useEffect, useMemo, useRef } from 'react';
import { createStore, useGridStore } from '@opengrid-ui/core';
import { emptyPreferences, localPreferenceStorage } from './preferences';
import type { ColumnPreferences, PersistenceOptions } from './preferences';

type Change = <K extends keyof ColumnPreferences>(key: K, value: ColumnPreferences[K]) => void;

interface Options {
  defaults: Partial<ColumnPreferences>;
  controlled: Partial<ColumnPreferences>;
  persistence: PersistenceOptions | undefined;
  onChange: Change;
}

export function usePreferences({ defaults, controlled, persistence, onChange }: Options) {
  const store = useMemo(() => createStore({ ...emptyPreferences, ...defaults }), []);
  const touched = useRef(new Set<keyof ColumnPreferences>());
  const writes = useRef(Promise.resolve());
  const lastSaved = useRef('');
  const [ready, restoredKey] = useMemo(() => [createStore(false), persistence?.key] as const, [persistence?.key]);
  const restored = useGridStore(ready, value => value);
  const stored = useGridStore(store, value => value);

  useEffect(() => {
    if (!persistence) return;
    const { key, storage, onError } = persistence;
    let active = true;
    lastSaved.current = '';
    void Promise.resolve().then(() => (storage ?? localPreferenceStorage()).get(key)).then(value => {
      if (!active) return;
      if (value) store.update(snapshot => ({
        ...snapshot,
        ...Object.fromEntries(Object.entries(value).filter(([field]) => !touched.current.has(field as keyof ColumnPreferences))),
      }));
      ready.update(() => true);
    }, error => {
      if (!active) return;
      onError?.(error);
      ready.update(() => true);
    });
    return () => { active = false; };
  }, [restoredKey, persistence?.storage, ready, store]);

  const resolved = { ...stored, ...controlled };
  const serialized = JSON.stringify(resolved);
  useEffect(() => {
    if (!persistence || !restored || serialized === lastSaved.current) return;
    const { key, storage, onError } = persistence;
    const timer = setTimeout(() => {
      lastSaved.current = serialized;
      writes.current = writes.current.then(() => (storage ?? localPreferenceStorage()).set(key, resolved)).catch(onError);
    }, 120);
    return () => clearTimeout(timer);
  }, [restored, serialized, persistence?.key, persistence?.storage]);

  function change<K extends keyof ColumnPreferences>(key: K, value: ColumnPreferences[K]) {
    touched.current.add(key);
    if (controlled[key] === undefined) store.update(snapshot => ({ ...snapshot, [key]: value }));
    onChange(key, value);
  }
  return { preferences: resolved, change };
}
