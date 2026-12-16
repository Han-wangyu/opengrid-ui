import type { GridRowSource } from '@opengrid-ui/core';
import type { ExportRowSnapshot, ExportRowSource, ExportSnapshot, OpenExportSnapshot } from '../react/types';
import { columnValue } from '../schema/columns';
import type { ProColumn } from '../schema/columns';

const blockRows = 512;
let nextSourceRevision = 0;

export interface CsvFormatOptions {
  quoteAllFields?: boolean;
  formulaGuard?: boolean;
}

function escape(value: unknown, quoteAllFields = false, formulaGuard = true) {
  let text = String(value ?? '');
  if (formulaGuard && typeof value === 'string' && /^[\t\r\n=+@-]/.test(text)) text = "'" + text;
  return (quoteAllFields || /[",\r\n]/.test(text)) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csvHeader<T>(columns: readonly ProColumn<T>[], options: CsvFormatOptions) {
  return columns.map(column => {
    const header = column.title ?? column.header;
    return escape(typeof header === 'string' ? header : column.id, options.quoteAllFields, options.formulaGuard ?? true);
  }).join(',');
}

function csvRow<T>(row: T, columns: readonly ProColumn<T>[], options: CsvFormatOptions) {
  return columns.map(column => escape(columnValue(column, row), options.quoteAllFields, options.formulaGuard ?? true)).join(',');
}

export function snapshotCSV<T>(
  { rows, columns }: ExportSnapshot<T>,
  { quoteAllFields = false, formulaGuard = true }: CsvFormatOptions = {},
): string {
  const options = { quoteAllFields, formulaGuard };
  return [csvHeader(columns, options), ...rows.map(row => csvRow(row, columns, options))].join('\r\n');
}

function saveCSV(parts: string[]) {
  const url = URL.createObjectURL(new Blob(parts, { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'opengrid.csv';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

async function downloadSourceCSV<T>(
  { rows }: ExportRowSnapshot<T>,
  columns: readonly ProColumn<T>[],
  options: CsvFormatOptions,
  signal?: AbortSignal,
) {
  const parts = ['\ufeff', csvHeader(columns, options)];
  let block: string[] = [];
  let started = performance.now();
  for await (const row of rows) {
    block.push(csvRow(row, columns, options));
    if (block.length === blockRows) {
      parts.push('\r\n', block.join('\r\n'));
      block = [];
      if (performance.now() - started >= 8) {
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        started = performance.now();
      }
    }
  }
  signal?.throwIfAborted();
  if (block.length) parts.push('\r\n', block.join('\r\n'));
  saveCSV(parts);
}

export function downloadCSV<T>(snapshot: ExportSnapshot<T>, options: CsvFormatOptions = {}): void | Promise<void> {
  if (snapshot.source) return downloadSourceCSV(snapshot.source, snapshot.columns, options, snapshot.signal);
  saveCSV(['\ufeff', snapshotCSV(snapshot, options)]);
}

export function captureGridSource<T>(source: GridRowSource<T>, columns: readonly ProColumn<T>[]): ExportRowSource<T> {
  const revision = ++nextSourceRevision;
  const ids = columns.map(column => column.id);
  return {
    total: source.length, revision,
    async read([start, end], _, signal) {
      const rows = await source.read(start, end, ids, signal);
      return { revision, rows: rows.map(row => row.value) };
    },
  };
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
  const { total, revision, blockSize = blockRows } = source;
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

export async function runExport<T>(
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
