import React from 'react';
import type { ReactNode } from 'react';
import type { ColumnPreferences, Density } from '../persistence/preferences';
import type { ResolvedProMessages } from '../react/locale';
import type { ProColumn } from '../schema/columns';
import { ColumnSettings } from './column-settings';

export function Toolbar<T>({ messages, prefs, columns, change, loading, updatedAt, locale, fullscreen, refresh, toggle,
  csv, xlsx, exporting, cancelExport, slot }: {
  messages: ResolvedProMessages; columns: readonly ProColumn<T>[]; prefs: ColumnPreferences; loading: boolean;
  updatedAt: number | undefined; locale: string; fullscreen: boolean; slot: ReactNode;
  change<K extends keyof ColumnPreferences>(key: K, value: ColumnPreferences[K]): void;
  refresh: (() => void) | undefined; toggle(): void; csv: (() => void) | undefined; xlsx: (() => void) | undefined;
  exporting: 'csv' | 'xlsx' | undefined; cancelExport: (() => void) | undefined;
}) {
  return <div className="og-pro-toolbar">
    <div>{slot}</div>
    <div className="og-pro-actions">
      {refresh && <button type="button" onClick={refresh} disabled={loading}>{messages.refresh}</button>}
      {updatedAt && <time dateTime={new Date(updatedAt).toISOString()}>{new Intl.DateTimeFormat(locale, { timeStyle: 'short' }).format(updatedAt)}</time>}
      <label>{messages.density}
        <select value={prefs.density} onChange={event => change('density', event.currentTarget.value as Density)}>
          {(['compact', 'normal', 'comfortable'] as const).map(density => <option key={density} value={density}>{messages[density]}</option>)}
        </select>
      </label>
      <button type="button" onClick={toggle} aria-pressed={fullscreen}>{fullscreen ? messages.exitFullscreen : messages.fullscreen}</button>
      <ColumnSettings columns={columns} prefs={prefs} change={change} messages={messages} />
      <button type="button" onClick={csv} disabled={!csv}>{exporting === 'csv' ? messages.exportingCsv : messages.exportCsv}</button>
      {xlsx && <button type="button" onClick={xlsx} disabled={!!exporting}>{exporting === 'xlsx' ? messages.exportingXlsx : messages.exportXlsx}</button>}
      {exporting && cancelExport && <button type="button" onClick={cancelExport}>{messages.cancelExport}</button>}
    </div>
  </div>;
}
