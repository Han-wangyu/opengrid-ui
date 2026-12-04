import type { ExportRowSnapshot, ExportRowSource, ExportSnapshot, OpenExportSnapshot } from '../react/types';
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

function waitForBlock<T>(read: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    void read.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

function exportRows<T>(source: ExportRowSource<T>, signal: AbortSignal): ExportRowSnapshot<T> {
  const { total, revision, blockSize = 512 } = source;
  if (!Number.isSafeInteger(total) || total < 0) throw new Error('Invalid export snapshot total');
  if (!Number.isSafeInteger(blockSize) || blockSize <= 0) throw new Error('Invalid export block size');

  async function* rows(): AsyncGenerator<T> {
    for (let start = 0; start < total; start += blockSize) {
      signal.throwIfAborted();
      const end = Math.min(start + blockSize, total);
      const block = await waitForBlock(source.read([start, end], revision, signal), signal);
      signal.throwIfAborted();
      if (block.revision !== revision) throw new Error('Export snapshot revision changed');
      if (block.rows.length !== end - start) throw new Error('Export snapshot size changed');
      for (const row of block.rows) {
        signal.throwIfAborted();
        yield row;
      }
    }
  }
  return { total, revision, rows: rows() };
}

export async function runWorkbookExport<T>(
  snapshot: ExportSnapshot<T>,
  open: OpenExportSnapshot<T> | undefined,
  write: (snapshot: ExportSnapshot<T>) => void | Promise<void>,
  signal: AbortSignal,
) {
  if (!open) {
    await write(snapshot);
    return;
  }
  const { pagination, ...query } = snapshot.query;
  signal.throwIfAborted();
  const source = await open(query, signal);
  try {
    signal.throwIfAborted();
    await write({ ...snapshot, signal, source: exportRows(source, signal) });
  } finally {
    await source.close?.();
  }
}
