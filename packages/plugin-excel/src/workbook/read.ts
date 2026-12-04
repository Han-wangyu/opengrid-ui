import { SaxesParser } from 'saxes';
import { unzipRaw } from 'unzipit';
import type { ZipEntry } from 'unzipit';
import type { CellValue } from '@opengrid-ui/core/engine';
import type { WorkbookReadRow } from './types';
import { columnOffset, decodeSpreadsheetString } from './xml';

const packageRoot = new URL('https://workbook.invalid/');
const relationshipNamespaces = [
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  'http://purl.oclc.org/ooxml/officeDocument/relationships',
];
const xmlChunkSize = 64 * 1024;
const leaf = (name: string) => name.slice(name.lastIndexOf(':') + 1);

function valueText(parser: SaxesParser<{ xmlns: false }>) {
  let current: string | undefined;
  let phonetic = false;
  const capture = (text: string) => { if (current !== undefined) current += text; };
  parser.on('text', capture);
  parser.on('cdata', capture);
  return {
    open(tag: string) {
      if (tag === 'rPh') phonetic = true;
      if (!phonetic && (tag === 'v' || tag === 't')) current = '';
    },
    close(tag: string) {
      if (tag === 'rPh') phonetic = false;
      if ((tag !== 'v' && tag !== 't') || current === undefined) return '';
      const value = decodeSpreadsheetString(current);
      current = undefined;
      return value;
    },
  };
}

async function* xmlChunks(entry: ZipEntry, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const reader = (await entry.stream({ chunkSize: xmlChunkSize })).getReader();
  const decoder = new TextDecoder();
  const cancel = () => reader.cancel().catch(() => {});
  const abort = () => { void cancel(); };
  signal?.addEventListener('abort', abort, { once: true });
  try {
    signal?.throwIfAborted();
    while (true) {
      const { value, done } = await reader.read();
      signal?.throwIfAborted();
      yield decoder.decode(value, { stream: !done });
      if (done) break;
    }
  } finally {
    signal?.removeEventListener('abort', abort);
    await cancel();
    reader.releaseLock();
  }
}

async function parsePart(entry: ZipEntry, parser: Pick<SaxesParser, 'write' | 'close'>, signal?: AbortSignal) {
  for await (const text of xmlChunks(entry, signal)) parser.write(text);
  parser.close();
}

function scalar(kind: string, text: string, shared: readonly string[]): CellValue {
  if (kind === 'inlineStr' || kind === 'str' || kind === 'd' || kind === 'e') return text;
  if (kind === 's') return shared[Number(text)] ?? null;
  if (kind === 'b') return text === '1' || text === 'true';
  if (text === '') return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : text;
}

function sheetParser(sheet: string, strings: readonly string[], output: WorkbookReadRow[]) {
  const parser = new SaxesParser({ xmlns: false });
  const text = valueText(parser);
  let row = 0;
  let cells: CellValue[] = [];
  let cell: { column: number; type: string; text: string } | undefined;

  parser.on('opentag', tag => {
    const kind = leaf(tag.name);
    text.open(kind);
    switch (kind) {
      case 'row': row = Number(tag.attributes.r || row + 1); cells = []; break;
      case 'c': cell = { column: tag.attributes.r ? columnOffset(tag.attributes.r) : cells.length, type: tag.attributes.t ?? 'n', text: '' }; break;
    }
  });
  parser.on('closetag', tag => {
    const kind = leaf(tag.name);
    const value = text.close(kind);
    if (cell && value) cell.text += value;
    switch (kind) {
      case 'c': {
        if (!cell) break;
        while (cells.length < cell.column) cells.push(null);
        cells[cell.column] = scalar(cell.type, cell.text, strings);
        cell = undefined;
        break;
      }
      case 'row': output.push({ sheet, row, cells }); break;
    }
  });
  return parser;
}

function sharedStringsParser(strings: string[]) {
  const parser = new SaxesParser({ xmlns: false });
  const text = valueText(parser);
  let value = '';
  parser.on('opentag', tag => {
    const kind = leaf(tag.name);
    if (kind === 'si') value = '';
    text.open(kind);
  });
  parser.on('closetag', tag => {
    const kind = leaf(tag.name);
    value += text.close(kind);
    if (kind === 'si') strings.push(value);
  });
  return parser;
}

async function readRelationships(entry: ZipEntry | undefined, source: string, signal?: AbortSignal) {
  const links = new Map<string, { path: string; type: string | undefined }>();
  if (!entry) return links;
  const base = new URL(source, packageRoot);
  const parser = new SaxesParser({ xmlns: false });
  parser.on('opentag', tag => {
    if (leaf(tag.name) !== 'Relationship') return;
    const { Id, Target, Type, TargetMode } = tag.attributes;
    if (!Id || !Target || TargetMode === 'External') return;
    const part = new URL(Target, base);
    if (part.origin === packageRoot.origin) links.set(Id, { path: part.pathname.slice(1), type: Type?.split('/').pop() });
  });
  await parsePart(entry, parser, signal);
  return links;
}

async function workbookTabs(entry: ZipEntry, signal?: AbortSignal) {
  const tabs: { id: string; name: string }[] = [];
  const parser = new SaxesParser({ xmlns: true });
  parser.on('opentag', tag => {
    if (tag.local !== 'sheet') return;
    const name = tag.attributes.name?.value;
    const reference = Object.values(tag.attributes).find(attr => attr.local === 'id' && relationshipNamespaces.includes(attr.uri));
    if (name && reference?.value) tabs.push({ id: reference.value, name: decodeSpreadsheetString(name) });
  });
  await parsePart(entry, parser, signal);
  return tabs;
}

export async function* readWorkbook(input: Blob, signal?: AbortSignal): AsyncGenerator<WorkbookReadRow> {
  signal?.throwIfAborted();
  const { entries } = await unzipRaw(input);
  signal?.throwIfAborted();
  const parts = new Map(entries.map(entry => [entry.name, entry]));
  const rootLinks = await readRelationships(parts.get('_rels/.rels'), '', signal);
  const workbookPath = [...rootLinks.values()].find(link => link.type === 'officeDocument')?.path ?? 'xl/workbook.xml';
  const workbook = parts.get(workbookPath);
  if (!workbook) throw new Error('The workbook part is missing');
  const separator = workbookPath.lastIndexOf('/') + 1;
  const folder = workbookPath.slice(0, separator);
  const relationshipsPath = `${folder}_rels/${workbookPath.slice(separator)}.rels`;
  const links = await readRelationships(parts.get(relationshipsPath), workbookPath, signal);
  const tabs = await workbookTabs(workbook, signal);
  const worksheets = tabs.flatMap(({ id, name }) => {
    const link = links.get(id);
    return link && (!link.type || link.type === 'worksheet') ? [{ name, path: link.path }] : [];
  });
  if (!worksheets.length) throw new Error('The workbook does not contain any readable worksheets');

  const strings: string[] = [];
  const stringsPath = [...links.values()].find(link => link.type === 'sharedStrings')?.path ?? `${folder}sharedStrings.xml`;
  const table = parts.get(stringsPath);
  if (table) await parsePart(table, sharedStringsParser(strings), signal);

  for (const { name, path } of worksheets) {
    const entry = parts.get(path);
    if (!entry) throw new Error(`The worksheet part is missing for ${name}`);
    const rows: WorkbookReadRow[] = [];
    const parser = sheetParser(name, strings, rows);
    for await (const text of xmlChunks(entry, signal)) {
      parser.write(text);
      for (const row of rows) {
        signal?.throwIfAborted();
        yield row;
      }
      rows.length = 0;
    }
    parser.close();
  }
}
