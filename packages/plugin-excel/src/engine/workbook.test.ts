import { expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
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

it('streams workbook tabs in order and checks cancellation between buffered rows', async () => {
  const fixture = new URL('../../../../tests/browser/fixtures/workbook-tab-order.xlsx', import.meta.url);
  const workbook = new Blob([new Uint8Array(await readFile(fixture))]);
  expect(await collect(readWorkbook(workbook))).toEqual([
    { sheet: 'Overview', row: 1, cells: ['Description', 'Amount'] },
    { sheet: 'Overview', row: 2, cells: ['Opening balance', 800] },
    { sheet: 'Transactions', row: 1, cells: ['Description', 'Amount'] },
    { sheet: 'Transactions', row: 2, cells: ['Card purchase', 14.5] },
  ]);

  const abort = new AbortController();
  const rows = readWorkbook(workbook, abort.signal);
  await expect(rows.next()).resolves.toMatchObject({ value: { sheet: 'Overview', row: 1 } });
  abort.abort(new Error('stop importing'));
  await expect(rows.next()).rejects.toThrow('stop importing');
});

it('seeks to related parts and leaves later worksheets unopened when iteration stops', async () => {
  const relations = 'http://purl.oclc.org/ooxml/officeDocument/relationships';
  const archive = zipSync({
    'data/later.xml': strToU8(' '.repeat(150_000) + '<worksheet'),
    '_rels/.rels': strToU8(`<Relationships><Relationship Id="main" Type="${relations}/officeDocument" Target="/records/book.xml"/></Relationships>`),
    'records/book.xml': strToU8(`<workbook xmlns:link="${relations}"><sheets><sheet name="Chart" link:id="chart"/><sheet name="Overview" link:id="first"/><sheet name="Later" link:id="later"/></sheets></workbook>`),
    'records/_rels/book.xml.rels': strToU8(`<Relationships><Relationship Id="chart" Type="${relations}/chartsheet" Target="chart.xml"/>`
      + `<Relationship Id="first" Type="${relations}/worksheet" Target="../data/first.xml"/>`
      + `<Relationship Id="later" Type="${relations}/worksheet" Target="../data/later.xml"/>`
      + `<Relationship Id="text" Type="${relations}/sharedStrings" Target="/data/text.xml"/></Relationships>`),
    'records/chart.xml': strToU8('<chartsheet'),
    'data/first.xml': strToU8('<worksheet><sheetData><row><c t="s"><v>0</v></c></row></sheetData></worksheet>'),
    'data/text.xml': strToU8('<sst><si><t>First row</t></si></sst>'),
  }, { level: 0 });
  const offsets: number[] = [];
  class TracedWorkbook extends Blob {
    override slice(start = 0, end?: number, type?: string) {
      offsets.push(start);
      return super.slice(start, end, type);
    }
  }
  const workbook = new TracedWorkbook([new Uint8Array(archive)]);
  const rows = readWorkbook(workbook);
  await expect(rows.next()).resolves.toEqual({ done: false, value: { sheet: 'Overview', row: 1, cells: ['First row'] } });
  await rows.return(undefined);
  expect(offsets.length).toBeGreaterThan(0);
  expect(offsets).not.toContain(0);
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

it('writes spreadsheet escapes without losing text or mistaking literal tokens for escapes', async () => {
  const sheet = '账户\t_x0041_\n明细';
  const values = ['A\r\nB\t终🙂', '\u0000\u000b\u001f\uffff', '_x000D_x0041_ _x005f_', '𠮷 & <x>'];
  const bytes = await writeWorkbook([{ name: sheet, columns: [], headers: [], rows: [values] }]);
  const parts = unzipSync(bytes);
  const worksheet = strFromU8(parts['xl/worksheets/sheet1.xml']!);
  expect(worksheet).toContain('A_x000D_\nB\t终🙂');
  expect(worksheet).toContain('_x0000__x000B__x001F__xFFFF_');
  expect(worksheet).toContain('_x005F_x000D_x005F_x0041_ _x005F_x005f_');
  expect(worksheet).toContain('𠮷 &amp; &lt;x&gt;');
  expect(strFromU8(parts['xl/workbook.xml']!)).toContain('账户_x0009__x005F_x0041__x000A_明细');
  expect(await collect(readWorkbook(new Blob([new Uint8Array(bytes)])))).toEqual([{ sheet, row: 1, cells: values }]);
});

it('reads SpreadsheetML text escapes in shared strings, rich runs and cached formula strings', async () => {
  const workbook = zipSync({
    'xl/workbook.xml': strToU8('<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Names _x005f_x0041_" r:id="r1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/sharedStrings.xml': strToU8('<sst><si><r><t>分_x000d_</t></r><rPh sb="0" eb="1"><t>ignore</t></rPh><r><t>类</t></r></si>'
      + '<si><r><t>_x00</t></r><r><t>41_</t></r></si><si><t>_x005F_x0042_</t></si></sst>'),
    'xl/worksheets/sheet1.xml': strToU8('<worksheet><sheetData><row r="7">'
      + '<c r="A7" t="s"><v>0</v></c><c r="B7" t="s"><v>1</v></c><c r="C7" t="s"><v>2</v></c>'
      + '<c r="E7" t="inlineStr"><is><r><t><![CDATA[_x000D_]]></t></r><r><t>𠮷</t></r><rPh sb="1" eb="2"><t>ignore</t></rPh></is></c>'
      + '<c r="F7" t="str"><f>CHAR(13)</f><v>_x000d_</v></c></row></sheetData></worksheet>'),
  });
  expect(await collect(readWorkbook(new Blob([new Uint8Array(workbook)])))).toEqual([
    { sheet: 'Names _x0041_', row: 7, cells: ['分\r类', '_x0041_', '_x0042_', null, '\r𠮷', '\r'] },
  ]);
});
