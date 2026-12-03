import { expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { readCSV } from './read-csv';
import { readWorkbook } from '../workbook/read';
import { rowsFromSnapshot, writeWorkbook } from '../workbook/write';

async function collect<T>(items: AsyncIterable<T>): Promise<T[]> {
  const rows: T[] = [];
  for await (const row of items) rows.push(row);
  return rows;
}

it('streams a styled multisheet Excel workbook with frozen source revision', async () => {
  const calls: unknown[] = [];
  const columns = [{ id: 'name', header: 'Name', width: 16 }, { id: 'price', header: 'Price', style: 'currency' }];
  const rows = rowsFromSnapshot({
    revision: 7, total: 2,
    async read([start, end], rev) {
      calls.push([start, end, rev]);
      return [['A & B', 38.2], ['中文输入', 20]].slice(start, end);
    },
  }, 1);
  const bytes = await writeWorkbook([
    { name: 'Q1 & Q2', columns, rows, headers: [['Summary', null], ['Name', 'Price']], merges: ['A1:B1'] },
    { name: 'Flags', columns, rows: [[true, { value: ' literal <x> ', style: 'accent' }], [false, null]] },
  ], { styles: { currency: { numberFormat: '"$"#,##0.00', align: 'right' }, accent: { bold: true, fillColor: '#AABBCC' } } });
  expect(calls).toEqual([[0, 1, 7], [1, 2, 7]]);
  const entries = unzipSync(bytes);
  expect(strFromU8(entries['xl/worksheets/sheet1.xml']!)).toContain('<mergeCell ref="A1:B1"/>');
  expect(strFromU8(entries['xl/styles.xml']!)).toContain('FFAABBCC');
  const result = await collect(readWorkbook(new Blob([new Uint8Array(bytes)])));
  expect(result.map(row => [row.sheet, row.cells])).toEqual([
    ['Q1 & Q2', ['Summary', null]], ['Q1 & Q2', ['Name', 'Price']], ['Q1 & Q2', ['A & B', 38.2]], ['Q1 & Q2', ['中文输入', 20]],
    ['Flags', ['Name', 'Price']], ['Flags', [true, ' literal <x> ']], ['Flags', [false, null]],
  ]);
  let output = 0;
  const sink = new WritableStream<Uint8Array>({ write(chunk) { output += chunk.length; } });
  expect(await writeWorkbook([{ name: 'Sink', columns, rows: [[1, 2]] }], { sink })).toEqual(new Uint8Array());
  expect(output).toBeGreaterThan(100);
  await expect(writeWorkbook([{ name: 'bad/name', columns, rows: [] }])).rejects.toThrow('Invalid');
  await expect(collect(rowsFromSnapshot({ total: 1, revision: 3, read: async () => [] }))).rejects.toThrow('size changed');
});

it('parses CSV by chunks across UTF-8, quotes and CRLF boundaries', async () => {
  const encoded = new TextEncoder().encode('name,note\r\n中文,"text, \""quoted\""\nrow"\r\nempty,\r\n');
  async function* bytes() { for (const byte of encoded) yield Uint8Array.of(byte); }
  expect(await collect(readCSV(bytes()))).toEqual([['name', 'note'], ['中文', 'text, "quoted"\nrow'], ['empty', '']]);
  expect(await collect(readCSV(new Blob(['first\tlast\rtest\tx']), { delimiter: '\t' }))).toEqual([['first', 'last'], ['test', 'x']]);
  expect(await collect(readCSV(new Blob(['""'])))).toEqual([['']]);
  await expect(collect(readCSV(new Blob(['"still open'])))).rejects.toThrow('Unclosed');
  await expect(collect(readCSV(new Blob(['a"b'])))).rejects.toThrow('Unexpected quote');
  await expect(collect(readCSV(new Blob([]), { delimiter: '::' }))).rejects.toThrow('single');
  const abort = new AbortController();
  abort.abort(new Error('stop reading'));
  await expect(collect(readCSV(new Blob(['a,b']), { signal: abort.signal }))).rejects.toThrow('stop reading');
});
