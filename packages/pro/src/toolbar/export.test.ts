import { expect, it, vi } from 'vitest';
import type { ExportRowSource, ExportSnapshot } from '../react/types';
import { runExport } from './export';

const page: ExportSnapshot<string> = {
  rows: ['visible'], columns: [{ id: 'name' }],
  query: { pagination: { page: 2, pageSize: 1 }, sorting: [], filters: [], activeTab: 'all' },
};

it('provides the visible page without opening an export snapshot', async () => {
  const signal = new AbortController().signal;
  const write = vi.fn();
  await runExport(page, undefined, write, signal);
  expect(write).toHaveBeenCalledExactlyOnceWith(page);
});

it('closes a source that opens after cancellation before handing rows to the writer', async () => {
  const abort = new AbortController();
  const close = vi.fn();
  const write = vi.fn();
  const read = vi.fn();
  const open = async () => {
    abort.abort(new Error('cancelled'));
    return { total: 1, revision: 1, close, read };
  };
  await expect(runExport(page, open, write, abort.signal)).rejects.toThrow('cancelled');
  expect(close).toHaveBeenCalledOnce();
  expect(read).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
});

it('rejects a short export block and releases the source', async () => {
  const signal = new AbortController().signal;
  const source: ExportRowSource<string> = {
    total: 2, blockSize: 2, revision: 'read-1', close: vi.fn(),
    read: vi.fn(async () => ({ revision: 'read-1', rows: ['too short'] })),
  };
  const received: string[] = [];
  await expect(runExport(page, () => source, async ({ source }) => {
    for await (const row of source!.rows) received.push(row);
  }, signal)).rejects.toThrow('Export snapshot size changed');
  expect(received).toEqual([]);
  expect(source.read).toHaveBeenCalledExactlyOnceWith([0, 2], 'read-1', signal);
  expect(source.close).toHaveBeenCalledOnce();
});

it('stops yielding buffered export rows after cancellation', async () => {
  const abort = new AbortController();
  const source: ExportRowSource<string> = {
    total: 2, revision: 1, close: vi.fn(),
    read: vi.fn(async () => ({ revision: 1, rows: ['first', 'second'] })),
  };
  const received: string[] = [];
  await expect(runExport(page, () => source, async ({ source }) => {
    for await (const row of source!.rows) {
      received.push(row);
      abort.abort(new Error('cancelled'));
    }
  }, abort.signal)).rejects.toThrow('cancelled');
  expect(received).toEqual(['first']);
  expect(source.close).toHaveBeenCalledOnce();
});

import { snapshotCSV } from './export';

interface CsvFixture {
  id: number;
  name: string;
}

const csvSnapshot = (rows: CsvFixture[]) => ({
  rows,
  columns: [{ id: 'id' }, { id: 'name' }],
  query: page.query,
}) satisfies ExportSnapshot<CsvFixture>;

it('keeps the default CSV dialect: minimal quoting with formula guard', () => {
  expect(snapshotCSV(csvSnapshot([{ id: 1, name: '=1+2' }, { id: 2, name: 'a, b' }])))
    .toBe('id,name\r\n1,\'=1+2\r\n2,"a, b"');
});

it('matches the AG Grid wire dialect when quoteAllFields is set and formula guard disabled', () => {
  expect(snapshotCSV(csvSnapshot([{ id: 1, name: '=1+2' }, { id: 2, name: 'say "hi"' }, { id: 3, name: '' }]),
    { quoteAllFields: true, formulaGuard: false }))
    .toBe('"id","name"\r\n"1","=1+2"\r\n"2","say ""hi"""\r\n"3",""');
});
