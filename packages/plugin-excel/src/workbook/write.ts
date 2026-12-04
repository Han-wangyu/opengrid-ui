import { strToU8, Zip, ZipDeflate } from 'fflate';
import type { CellValue } from '@opengrid-ui/core/engine';
import type { WorkbookCell, WorkbookOptions, WorkbookSheet, WorkbookStyle } from './types';
import { excelColumn, mainNS, officeNS, packageNS, spreadsheetString, styleXML, xml, xmlHeader } from './xml';

const contentNS = 'http://schemas.openxmlformats.org/package/2006/content-types';
const maxRows = 1_048_576;
const maxColumns = 16_384;
const headerStyle: WorkbookStyle = { bold: true, fillColor: 'EDF2FA', fontColor: '172534' };
type Row = readonly (CellValue | WorkbookCell)[];

function xmlParts(sheets: readonly WorkbookSheet[], styles: readonly WorkbookStyle[]) {
  const rows = sheets.map((sheet, index) => `<sheet name="${spreadsheetString(sheet.name, true)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('');
  const entries = sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="${officeNS}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('');
  const declarations = sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('');
  return {
    '[Content_Types].xml': xmlHeader + `<Types xmlns="${contentNS}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${declarations}</Types>`,
    '_rels/.rels': xmlHeader + `<Relationships xmlns="${packageNS}"><Relationship Id="rId1" Type="${officeNS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': xmlHeader + `<workbook xmlns="${mainNS}" xmlns:r="${officeNS}"><sheets>${rows}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': xmlHeader + `<Relationships xmlns="${packageNS}">${entries}<Relationship Id="rIdStyles" Type="${officeNS}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': styleXML(styles),
  };
}

function cellXML(cell: CellValue | WorkbookCell, reference: string, style: number) {
  const value = cell !== null && typeof cell === 'object' ? cell.value : cell;
  const tag = `<c r="${reference}" s="${style}"`;
  if (value === null) return tag + '/>';
  if (typeof value === 'number' && Number.isFinite(value)) return tag + `><v>${value}</v></c>`;
  if (typeof value === 'boolean') return tag + ` t="b"><v>${Number(value)}</v></c>`;
  return tag + ` t="inlineStr"><is><t xml:space="preserve">${spreadsheetString(String(value))}</t></is></c>`;
}

function styleAt(cell: CellValue | WorkbookCell, style: string | undefined, styles: ReadonlyMap<string, number>) {
  const override = cell !== null && typeof cell === 'object' ? cell.style : undefined;
  return styles.get(override ?? style ?? '') ?? 0;
}

function validateSheets(sheets: readonly WorkbookSheet[]) {
  if (!sheets.length) throw new Error('A workbook requires at least one sheet');
  const names = new Set<string>();
  for (const sheet of sheets) {
    if (!sheet.name || sheet.name.length > 31 || /[\\/?*:[\]]/.test(sheet.name) || names.has(sheet.name.toLowerCase())) {
      throw new Error(`Invalid or duplicate sheet name: ${sheet.name}`);
    }
    names.add(sheet.name.toLowerCase());
    if (sheet.columns.length > maxColumns) throw new Error('A sheet cannot exceed 16,384 columns');
  }
}

function waitForWork<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const cancel = () => reject(signal.reason);
    if (signal.aborted) cancel();
    else signal.addEventListener('abort', cancel, { once: true });
    void work.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel));
  });
}

async function* readRows(rows: AsyncIterable<Row>, signal: AbortSignal) {
  const iterator = rows[Symbol.asyncIterator]();
  let done = false;
  try {
    while (true) {
      signal.throwIfAborted();
      const next = await waitForWork(iterator.next(), signal);
      if (next.done) {
        done = true;
        return;
      }
      signal.throwIfAborted();
      yield next.value;
    }
  } finally {
    if (!done && iterator.return) {
      const close = Promise.resolve().then(() => iterator.return?.());
      await waitForWork(close, signal).catch(() => {});
    }
  }
}

export async function writeWorkbook(sheets: readonly WorkbookSheet[], options: WorkbookOptions = {}): Promise<Uint8Array> {
  options.signal?.throwIfAborted();
  validateSheets(sheets);
  const writer = options.sink?.getWriter();
  const operation = new AbortController();
  const { signal } = operation;
  const cancel = () => operation.abort(options.signal?.reason);
  options.signal?.addEventListener('abort', cancel, { once: true });
  void writer?.closed.catch(error => operation.abort(error));
  const chunks: Uint8Array[] = [];
  let finished = false;
  const zip = new Zip((error, chunk, final) => {
    if (error) { operation.abort(error); return; }
    chunks.push(chunk);
    finished = final;
  });

  async function flush() {
    signal.throwIfAborted();
    if (!writer) return;
    for (const chunk of chunks) {
      signal.throwIfAborted();
      await waitForWork(writer.write(chunk), signal);
    }
    chunks.length = 0;
  }

  function file(name: string) {
    const stream = new ZipDeflate(name, { level: 3 });
    zip.add(stream);
    return (value: string, final = false) => stream.push(strToU8(value), final);
  }

  try {
    const entries = [['__header', headerStyle], ...Object.entries(options.styles ?? {})] as const;
    const styleIds = new Map(entries.map(([name], index) => [name, index + 1]));
    for (const [name, contents] of Object.entries(xmlParts(sheets, entries.map(([, style]) => style)))) file(name)(contents, true);
    await flush();
    let started = performance.now();
    for (const [index, sheet] of sheets.entries()) {
      signal.throwIfAborted();
      const write = file(`xl/worksheets/sheet${index + 1}.xml`);
      const widths = sheet.columns.map(({ width }, column) => width === undefined ? '' : `<col min="${column + 1}" max="${column + 1}" width="${width}" customWidth="1"/>`).join('');
      write(xmlHeader + `<worksheet xmlns="${mainNS}">${widths ? `<cols>${widths}</cols>` : ''}<sheetData>`);
      let row = 0;
      let buffer = '';
      function append(cells: Row, header: boolean) {
        row++;
        if (row > maxRows || cells.length > maxColumns) throw new Error('The sheet exceeds Excel worksheet dimensions');
        buffer += `<row r="${row}">${cells.map((cell, column) => {
          const style = styleAt(cell, header ? '__header' : sheet.columns[column]?.style, styleIds);
          return cellXML(cell, excelColumn(column) + String(row), style);
        }).join('')}</row>`;
      }
      for (const fields of sheet.headers ?? [sheet.columns.map(column => column.header)]) append(fields, true);
      const rows = Symbol.asyncIterator in sheet.rows ? readRows(sheet.rows, signal) : sheet.rows;
      for await (const cells of rows) {
        signal.throwIfAborted();
        append(cells, false);
        if (row % 256 === 0) {
          write(buffer);
          buffer = '';
          await flush();
          if (performance.now() - started >= 8) {
            await new Promise<void>(resolve => setTimeout(resolve, 0));
            signal.throwIfAborted();
            started = performance.now();
          }
        }
      }
      signal.throwIfAborted();
      const merges = sheet.merges?.length ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map(range => `<mergeCell ref="${xml(range)}"/>`).join('')}</mergeCells>` : '';
      write(buffer + '</sheetData>' + merges + '</worksheet>', true);
      await flush();
    }
    zip.end();
    await flush();
    signal.throwIfAborted();
    if (!finished) throw new Error('Incomplete workbook archive');
    await writer?.close();
    const bytes = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    return bytes;
  } catch (error) {
    zip.terminate();
    if (writer) await waitForWork(writer.abort(error), signal).catch(() => {});
    throw error;
  } finally {
    options.signal?.removeEventListener('abort', cancel);
    writer?.releaseLock();
  }
}

export interface RowSnapshot {
  total: number;
  revision: string | number;
  read(range: readonly [number, number], revision: string | number): Promise<readonly (readonly (CellValue | WorkbookCell)[])[]>;
}

export async function* rowsFromSnapshot(snapshot: RowSnapshot, page = 512) {
  if (!Number.isInteger(page) || page <= 0) throw new Error('Snapshot blocks must have positive integer size');
  const { revision, total } = snapshot;
  for (let start = 0; start < total; start += page) {
    const end = Math.min(total, start + page);
    const rows = await snapshot.read([start, end], revision);
    if (rows.length !== end - start) throw new Error('Snapshot size changed during export');
    yield* rows;
  }
}
