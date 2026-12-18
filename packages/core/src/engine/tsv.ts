import type { CellValue } from './protocol';

export function formatTSV(rows: readonly (readonly CellValue[])[]): string {
  return rows.map(row => {
    const fields = row.map(value => {
      const text = String(value ?? '');
      return /[\t\n\r"]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    });
    // A quoted empty cell distinguishes a one-cell row from a final line break.
    return fields.length === 1 && fields[0] === '' ? '""' : fields.join('\t');
  }).join('\r\n');
}

export function parseTSV(input: string): string[][] {
  const result: string[][] = [];
  let row: string[] = [];
  let field = '';
  let mode: 'plain' | 'quoted' | 'closed' = 'plain';
  let ended = false;
  for (let index = 0; index < input.length; index++) {
    const char = input[index]!;
    ended = false;
    if (mode === 'quoted') {
      if (char !== '"') field += char;
      else if (input[index + 1] === '"') { field += '"'; index++; }
      else mode = 'closed';
      continue;
    }
    if (char === '\t') {
      row.push(field);
      field = '';
      mode = 'plain';
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && input[index + 1] === '\n') index++;
      result.push([...row, field]);
      row = [];
      field = '';
      mode = 'plain';
      ended = true;
    } else {
      if (mode === 'closed') throw new Error('Unexpected character after quoted TSV field');
      if (char === '"' && field === '') mode = 'quoted';
      else field += char;
    }
  }
  if (mode === 'quoted') throw new Error('Unclosed quote in TSV');
  if (!ended) result.push([...row, field]);
  return result;
}

// `previous` is undefined for a row missing the field (probe16); an empty edit
// there still coerces to null and any other text falls through to a string.
export function coerceCell(text: string, previous: CellValue | undefined): CellValue {
  if (text === '' && typeof previous !== 'string') return null;
  if (typeof previous === 'number') {
    const numeric = Number(text);
    if (!Number.isFinite(numeric) || text.trim() === '') throw new Error('This cell requires a number');
    return numeric;
  }
  if (typeof previous === 'boolean') {
    const normalized = text.trim().toLowerCase();
    if (normalized === 'true' || normalized === 'false') return normalized === 'true';
    throw new Error('This cell requires true or false');
  }
  return text;
}
