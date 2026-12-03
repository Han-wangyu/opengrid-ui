import type { CellValue } from './protocol';

export function formatTSV(rows: readonly (readonly CellValue[])[]): string {
  return rows.map(row => row.map(value => {
    const text = String(value ?? '');
    return /[\t\n\r"]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }).join('\t')).join('\r\n');
}

export function parseTSV(input: string): string[][] {
  const result: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let ended = false;
  for (let index = 0; index < input.length; index++) {
    const char = input[index]!;
    ended = false;
    if (quoted) {
      if (char !== '"') field += char;
      else if (input[index + 1] === '"') { field += '"'; index++; }
      else quoted = false;
      continue;
    }
    if (char === '"' && field === '' && (index === 0 || /[\t\r\n]/.test(input[index - 1]!))) {
      quoted = true;
    } else if (char === '\t') {
      row.push(field);
      field = '';
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && input[index + 1] === '\n') index++;
      result.push([...row, field]);
      row = [];
      field = '';
      ended = true;
    } else {
      field += char;
    }
  }
  if (quoted) throw new Error('Unclosed quote in TSV');
  if (!ended) result.push([...row, field]);
  return result;
}

export function coerceCell(text: string, previous: CellValue): CellValue {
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

export interface RangeStats { count: number; sum: number; average: number | null; min: number | null; max: number | null }
export function rangeStats(values: Iterable<CellValue>): RangeStats {
  let count = 0;
  let numbers = 0;
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    if (value !== '' && value !== null) count++;
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    numbers++;
    sum += value;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return { count, sum, average: numbers ? sum / numbers : null, min: numbers ? min : null, max: numbers ? max : null };
}
