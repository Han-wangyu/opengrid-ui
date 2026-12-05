import React, { useState } from 'react';
import { ProGrid } from '@opengrid-ui/arco';
import type { ColumnPreferences, PreferenceStorage, ProColumn } from '@opengrid-ui/pro';

const rows = [{ name: 'Lumen', amount: 42 }];
const columns: readonly ProColumn<typeof rows[number]>[] = [
  { id: 'name', title: 'Name', width: 140 }, { id: 'amount', title: 'Amount', width: 100 },
];
const reads: { scope: string; accept(): void; fail(): void }[] = [];
const writes: { scope: string; value: ColumnPreferences; accept(): void }[] = [];

function storage(name: string, values: Record<string, Partial<ColumnPreferences>>): PreferenceStorage {
  return {
    get(key) {
      return new Promise((resolve, reject) => reads.push({ scope: `${name}:${key}`,
        accept: () => resolve(values[key] ?? null), fail: () => reject(new Error('Storage unavailable')),
      }));
    },
    set(key, value) {
      return new Promise(resolve => writes.push({ scope: `${name}:${key}`, value,
        accept() { values[key] = value; resolve(); },
      }));
    },
  };
}
const primary = storage('primary', {
  a: { density: 'compact', columnVisibility: { amount: false } },
  b: { density: 'compact', columnVisibility: { amount: true } },
});
const secondary = storage('secondary', { a: { density: 'comfortable', columnVisibility: { amount: true } } });

declare global {
  interface Window {
    preferenceProbe?: { reads: typeof reads; writes: typeof writes };
  }
}
window.preferenceProbe = { reads, writes };

export function PreferenceProfilesFixture() {
  const [key, setKey] = useState('a');
  const [backend, setBackend] = useState(primary);
  const [errors, setErrors] = useState(0);
  const [instance, setInstance] = useState(0);
  return <>
    <button type="button" onClick={() => setKey('a')}>Profile A</button>
    <button type="button" onClick={() => setKey('b')}>Profile B</button>
    <button type="button" onClick={() => setBackend(primary)}>Primary storage</button>
    <button type="button" onClick={() => setBackend(secondary)}>Secondary storage</button>
    <button type="button" onClick={() => setInstance(value => value + 1)}>Remount grid</button>
    <output aria-label="Preference errors">{errors}</output>
    <ProGrid key={instance} rows={rows} columns={columns} getRowId={row => row.name} label="Saved columns"
      gridLocale="en-US" form={false} persistence={{ key, storage: backend, onError: () => setErrors(count => count + 1) }} />
  </>;
}
