import { expect, it, vi } from 'vitest';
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

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(complete => { resolve = complete; });
  return { promise, resolve };
}

async function beforeRelease(task: Promise<unknown>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([task, new Promise(resolve => { timer = setTimeout(() => resolve('still pending'), 250); })]);
  } finally {
    clearTimeout(timer);
  }
}

it('rejects an already aborted workbook without touching its source or sink', async () => {
  const reason = new Error('Cancelled before export');
  const rows = { [Symbol.iterator]: vi.fn(() => [][Symbol.iterator]()) };
  const write = vi.fn();
  const sink = new WritableStream<Uint8Array>({ write });
  await expect(writeWorkbook([{ name: 'Sheet', columns: [], rows }], { signal: AbortSignal.abort(reason), sink }))
    .rejects.toBe(reason);
  expect(rows[Symbol.iterator]).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
  expect(sink.locked).toBe(false);
  await expect(writeWorkbook([{ name: 'Retry', columns: [], rows: [] }], { sink })).resolves.toEqual(new Uint8Array());
});

it('cancels a workbook while an async iterator is waiting for its next row', async () => {
  const reason = new Error('Cancelled during read');
  const cancellation = new AbortController();
  const started = deferred();
  const pending = deferred<IteratorResult<readonly [number]>>();
  const close = vi.fn(async () => ({ done: true as const, value: undefined }));
  const rows = {
    [Symbol.asyncIterator]() {
      return { next() { started.resolve(); return pending.promise; }, return: close };
    },
  };
  const outcome = writeWorkbook([{ name: 'Sheet', columns: [], rows }], { signal: cancellation.signal })
    .catch(error => error);
  await started.promise;
  cancellation.abort(reason);
  try {
    expect(await beforeRelease(outcome)).toBe(reason);
    expect(close).toHaveBeenCalledOnce();
  } finally {
    pending.resolve({ done: true, value: undefined });
    await outcome;
  }
});

it('signals a blocked sink and cancels without pulling rows or committing the stream', async () => {
  const reason = new Error('Cancelled during write');
  const cancellation = new AbortController();
  const started = deferred<AbortSignal>();
  const pending = deferred();
  const write = vi.fn((_chunk: Uint8Array, controller: WritableStreamDefaultController) => {
    started.resolve(controller.signal);
    return pending.promise;
  });
  const truncated = deferred<unknown>();
  const close = vi.fn();
  const sink = new WritableStream<Uint8Array>({ write, close, abort: truncated.resolve });
  const rows = { [Symbol.iterator]: vi.fn(() => [[1] as const][Symbol.iterator]()) };
  const outcome = writeWorkbook([{ name: 'Sheet', columns: [], rows }], { signal: cancellation.signal, sink })
    .catch(error => error);
  const signal = await started.promise;
  cancellation.abort(reason);
  try {
    expect(await beforeRelease(outcome)).toBe(reason);
    expect(signal.reason).toBe(reason);
    expect(rows[Symbol.iterator]).not.toHaveBeenCalled();
    expect(sink.locked).toBe(false);
  } finally {
    pending.resolve();
    await outcome;
  }
  expect(await beforeRelease(truncated.promise)).toBe(reason);
  expect(write).toHaveBeenCalledOnce();
  expect(close).not.toHaveBeenCalled();
});

it('stops a waiting row source when the workbook sink fails independently', async () => {
  const failure = new Error('Storage unavailable');
  let sinkController!: WritableStreamDefaultController;
  const sink = new WritableStream<Uint8Array>({ start(controller) { sinkController = controller; } });
  const readStarted = deferred();
  const pending = deferred<IteratorResult<readonly [number]>>();
  const close = vi.fn(async () => ({ done: true as const, value: undefined }));
  const rows = {
    [Symbol.asyncIterator]() {
      return { next() { readStarted.resolve(); return pending.promise; }, return: close };
    },
  };
  const outcome = writeWorkbook([{ name: 'Sheet', columns: [], rows }], { sink }).catch(error => error);
  await readStarted.promise;
  sinkController.error(failure);
  try {
    expect(await beforeRelease(outcome)).toBe(failure);
    expect(close).toHaveBeenCalledOnce();
    expect(sink.locked).toBe(false);
  } finally {
    pending.resolve({ done: true, value: undefined });
    await outcome;
  }
});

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

it('stops a waiting CSV stream and releases its lock while cleanup is pending', async () => {
  const cancel = new AbortController();
  const started = deferred();
  const cleaned = deferred();
  const onCancel = vi.fn(() => cleaned.promise);
  let input!: ReadableStreamDefaultController<Uint8Array>;
  const chunks = new ReadableStream<Uint8Array>({
    start(controller) { input = controller; },
    pull() { started.resolve(); },
    cancel: onCancel,
  });
  const outcome = readCSV(chunks, { signal: cancel.signal }).next().catch(error => error);
  await started.promise;
  const reason = new Error('Cancelled CSV stream');
  cancel.abort(reason);
  try {
    expect(await beforeRelease(outcome)).toBe(reason);
    expect(onCancel).toHaveBeenCalledWith(reason);
    expect(chunks.locked).toBe(false);
  } finally {
    if (!onCancel.mock.calls.length) input.close();
    cleaned.resolve();
    await outcome;
  }
});

it('closes a waiting CSV iterator without waiting for its next chunk or cleanup', async () => {
  const cancel = new AbortController();
  const started = deferred();
  const pending = deferred<IteratorResult<Uint8Array>>();
  const cleaned = deferred<IteratorResult<Uint8Array>>();
  const close = vi.fn(() => cleaned.promise);
  const chunks = { [Symbol.asyncIterator]: vi.fn(() => ({
    next() { started.resolve(); return pending.promise; }, return: close,
  })) };
  const reason = new Error('Cancelled CSV iterator');
  const outcome = readCSV(chunks, { signal: cancel.signal }).next().catch(error => error);
  await started.promise;
  cancel.abort(reason);
  try {
    expect(await beforeRelease(outcome)).toBe(reason);
    expect(close).toHaveBeenCalledOnce();
  } finally {
    pending.resolve({ done: true, value: undefined });
    cleaned.resolve({ done: true, value: undefined });
    await outcome;
  }
  chunks[Symbol.asyncIterator].mockClear();
  await expect(readCSV(chunks, { signal: cancel.signal }).next()).rejects.toBe(reason);
  expect(chunks[Symbol.asyncIterator]).not.toHaveBeenCalled();
});

it('discards buffered CSV rows after cancellation and releases a stream on early return', async () => {
  const cancel = new AbortController();
  const reason = new Error('Stopped between rows');
  const stop = vi.fn();
  const buffered = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(strToU8('first\nsecond\nthird')); }, cancel: stop,
  });
  const rows = readCSV(buffered, { signal: cancel.signal });
  expect(await rows.next()).toEqual({ value: ['first'], done: false });
  cancel.abort(reason);
  expect(stop).toHaveBeenCalledWith(reason);
  expect(buffered.locked).toBe(false);
  await expect(rows.next()).rejects.toBe(reason);

  const close = vi.fn();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(strToU8('first\nsecond')); }, cancel: close,
  });
  const preview = readCSV(stream);
  expect(await preview.next()).toEqual({ value: ['first'], done: false });
  await preview.return(undefined);
  expect(close).toHaveBeenCalledOnce();
  expect(stream.locked).toBe(false);
});

it('rejects extra characters after a closing CSV quote across chunk boundaries', async () => {
  async function* chunks() { yield strToU8('"amount"'); yield strToU8('USD,12'); }
  await expect(collect(readCSV(chunks()))).rejects.toThrow('Unexpected character after a quoted CSV field');
});

it('yields to cancellation while parsing a large in-memory CSV chunk', async () => {
  const abort = new AbortController();
  const reason = new Error('Stop parsing');
  const chunk = strToU8('invoice,\"账单𠮷\",325\r\n'.repeat(250_000));
  async function* chunks() { yield chunk; }
  const timer = setTimeout(() => abort.abort(reason), 0);
  let count = 0;
  async function read() {
    for await (const row of readCSV(chunks(), { signal: abort.signal })) {
      if (count === 0) expect(row).toEqual(['invoice', '账单𠮷', '325']);
      count++;
    }
  }
  try {
    await expect(read()).rejects.toBe(reason);
    expect(count).toBeLessThan(250_000);
  } finally {
    clearTimeout(timer);
  }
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
