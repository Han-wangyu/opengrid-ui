import { useEffect, useMemo } from 'react';
import { createStore, useGridStore } from '@opengrid-ui/core';
import { emptyPreferences, localPreferenceStorage } from './preferences';
import type { ColumnPreferences, PersistenceOptions, PreferenceStorage } from './preferences';

type Field = keyof ColumnPreferences;
type Change = <K extends Field>(key: K, value: ColumnPreferences[K]) => void;
type Writes = Map<PreferenceStorage | undefined, Map<string, Promise<void>>>;

interface Options {
  defaults: Partial<ColumnPreferences>;
  controlled: Partial<ColumnPreferences>;
  persistence: PersistenceOptions | undefined;
  onChange: Change;
}

function profile(initial: ColumnPreferences) {
  return {
    initial,
    store: createStore({ values: initial, restored: false }),
    edited: new Set<Field>(),
    read: undefined as Promise<Partial<ColumnPreferences> | null> | undefined,
    lastWrite: undefined as string | undefined,
    pending: undefined as (() => void) | undefined,
  };
}

function save(writes: Writes, storage: PreferenceStorage | undefined, key: string, value: ColumnPreferences) {
  const keys = writes.get(storage) ?? new Map<string, Promise<void>>();
  writes.set(storage, keys);
  const write = Promise.resolve(keys.get(key)).then(() => (storage ?? localPreferenceStorage()).set(key, value));
  const tail = write.then(release, release);
  keys.set(key, tail);
  function release() {
    if (keys.get(key) !== tail) return;
    keys.delete(key);
    if (keys.size === 0) writes.delete(storage);
  }
  return write;
}

function flush(scope: ReturnType<typeof profile>) {
  const pending = scope.pending;
  scope.pending = undefined;
  pending?.();
}

export function usePreferences({ defaults, controlled, persistence, onChange }: Options) {
  const key = persistence?.key;
  const storage = persistence?.storage;
  const scope = useMemo(() => profile({ ...emptyPreferences, ...defaults }), [key, storage]);
  const writes = useMemo<Writes>(() => new Map(), []);
  const { values, restored } = useGridStore(scope.store, value => value);

  useEffect(() => {
    if (!persistence) return;
    const { key, onError } = persistence;
    let active = true;
    scope.read ??= Promise.resolve(writes.get(storage)?.get(key)).then(() => (storage ?? localPreferenceStorage()).get(key));
    void scope.read.then(saved => {
      if (!active) return;
      const baseline = { ...scope.initial, ...saved };
      scope.lastWrite = JSON.stringify(baseline);
      scope.store.update(snapshot => ({
        values: { ...baseline, ...Object.fromEntries([...scope.edited].map(field => [field, snapshot.values[field]])) },
        restored: true,
      }));
    }, error => {
      if (active) onError?.(error);
    });
    return () => { active = false; flush(scope); };
  }, [scope]);

  const resolved = { ...values, ...controlled };
  const serialized = JSON.stringify(resolved);
  useEffect(() => {
    scope.pending = undefined;
    if (!persistence || !restored || serialized === scope.lastWrite) return;
    const { key, onError } = persistence;
    scope.pending = () => {
      scope.lastWrite = serialized;
      void save(writes, storage, key, resolved).catch(error => {
        if (scope.lastWrite === serialized) scope.lastWrite = undefined;
        onError?.(error);
      });
    };
    const timer = setTimeout(() => flush(scope), 120);
    return () => clearTimeout(timer);
  }, [scope, restored, serialized]);

  function change<K extends Field>(field: K, value: ColumnPreferences[K]) {
    if (controlled[field] === undefined) {
      scope.edited.add(field);
      scope.store.update(snapshot => ({ ...snapshot, values: { ...snapshot.values, [field]: value } }));
    }
    onChange(field, value);
  }
  return { preferences: resolved, change };
}
