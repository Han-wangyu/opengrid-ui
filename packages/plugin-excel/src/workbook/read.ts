import { Unzip, UnzipInflate } from 'fflate';
import { SaxesParser } from 'saxes';
import type { CellValue } from '@opengrid-ui/core/engine';
import type { WorkbookReadRow } from './types';
import { columnOffset, decodeSpreadsheetString } from './xml';

const workbookPath = 'xl/workbook.xml';
const relationshipsPath = 'xl/_rels/workbook.xml.rels';
const stringsPath = 'xl/sharedStrings.xml';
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

function streamXML(input: Blob, files: (name: string) => SaxesParser<{ xmlns: false }> | undefined) {
  let failure: unknown;
  const zip = new Unzip(file => {
    const parser = files(file.name);
    if (!parser) return;
    const decoder = new TextDecoder('utf-8');
    file.ondata = (error, bytes, final) => {
      if (error) { failure = error; return; }
      parser.write(decoder.decode(bytes, { stream: !final }));
      if (final) parser.close();
    };
    file.start();
  });
  zip.register(UnzipInflate);
  const reader = input.stream().getReader();
  return {
    async *chunks() {
      try {
        while (true) {
          const { value, done } = await reader.read();
          zip.push(value ?? new Uint8Array(), done);
          if (failure) throw failure;
          yield;
          if (done) break;
        }
      } finally {
        await reader.cancel();
        reader.releaseLock();
      }
    },
  };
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

export async function* readWorkbook(input: Blob, signal?: AbortSignal): AsyncGenerator<WorkbookReadRow> {
  const names = new Map<string, string>();
  const links = new Map<string, string>();
  const strings: string[] = [];
  const metadata = streamXML(input, name => {
    if (name === stringsPath) return sharedStringsParser(strings);
    if (name !== workbookPath && name !== relationshipsPath) return undefined;
    const parser = new SaxesParser({ xmlns: false });
    parser.on('opentag', tag => {
      const kind = leaf(tag.name);
      if (name === workbookPath && kind === 'sheet') {
        const id = tag.attributes['r:id'];
        const title = tag.attributes.name;
        if (id && title) names.set(id, decodeSpreadsheetString(title));
      }
      if (name === relationshipsPath && kind === 'Relationship') {
        const { Id, Target, TargetMode } = tag.attributes;
        if (Id && Target && TargetMode !== 'External') {
          const part = new URL(Target, 'https://workbook.invalid/xl/').pathname.slice(1);
          links.set(Id, part);
        }
      }
    });
    return parser;
  });
  const chunks = metadata.chunks();
  try {
    let state = await chunks.next();
    while (!state.done) {
      if (signal?.aborted) throw signal.reason;
      state = await chunks.next();
    }
  } finally {
    await chunks.return(undefined);
  }

  const paths = new Map([...names].flatMap(([id, name]) => {
    const path = links.get(id);
    return path ? [[path, name]] : [];
  }));
  if (!paths.size) throw new Error('The workbook does not contain any readable worksheets');
  const rows: WorkbookReadRow[] = [];
  const reader = streamXML(input, name => {
    const sheet = paths.get(name);
    return sheet ? sheetParser(sheet, strings, rows) : undefined;
  });
  for await (const _ of reader.chunks()) {
    if (signal?.aborted) throw signal.reason;
    yield* rows.splice(0);
  }
}
