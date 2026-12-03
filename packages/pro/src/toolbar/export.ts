import type { ExportSnapshot } from '../react/types';
import { columnValue } from '../schema/columns';

function escape(value: unknown) {
  let text = String(value ?? '');
  if (typeof value === 'string' && /^[\t\r\n=+@-]/.test(text)) text = "'" + text;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function snapshotCSV<T>({ rows, columns }: ExportSnapshot<T>): string {
  const headers = columns.map(column => {
    const header = column.title ?? column.header;
    return escape(typeof header === 'string' ? header : column.id);
  });
  return [headers, ...rows.map(row => columns.map(column => escape(columnValue(column, row))))].map(fields => fields.join(',')).join('\r\n');
}

export function downloadCSV<T>(snapshot: ExportSnapshot<T>) {
  const url = URL.createObjectURL(new Blob(['\ufeff', snapshotCSV(snapshot)], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'opengrid.csv';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
