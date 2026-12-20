// Default header-name derivation for field-only col defs. The reference grid
// splits a camel-cased field into words and capitalizes the first character;
// underscores, dashes, spaces and digits never trigger a split. Rules below
// were established against the 37.0.0 runtime, not its source.
export function humanizeFieldName(field: string): string {
  let out = '';
  for (let i = 0; i < field.length; i += 1) {
    const ch = field[i];
    if (i > 0 && ch !== undefined && ch >= 'A' && ch <= 'Z') {
      const prev = field[i - 1];
      const next = field[i + 1];
      const afterLowercase = prev !== undefined && prev >= 'a' && prev <= 'z';
      const acronymEnd = prev !== undefined && prev >= 'A' && prev <= 'Z'
        && next !== undefined && next >= 'a' && next <= 'z';
      if (afterLowercase || acronymEnd) out += ' ';
    }
    out += ch;
  }
  // The first letter of every space-delimited word is capitalized, so embedded
  // spaces in the field also start a new capitalized word.
  return out
    .split(' ')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

interface NamedColDef {
  colId?: unknown;
  headerName?: unknown;
  field?: unknown;
}

// Explicit headerName wins as-is; otherwise only a non-empty field is
// humanized. A colId without a field renders an empty header in v37.
export function resolveHeaderName(def: NamedColDef): string {
  if (def.headerName != null) return String(def.headerName);
  if (typeof def.field === 'string' && def.field !== '') return humanizeFieldName(def.field);
  return '';
}
