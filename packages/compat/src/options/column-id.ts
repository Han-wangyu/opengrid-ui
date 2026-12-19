import type { CompatColDef } from '../types';

// Single source of truth for synthetic column identity: the rendered grid
// (options/columns.ts) and the find model (find/find-model.ts) must never
// disagree about a column's id.
export function fallbackColumnId(prefix: string, index: number): string {
  return prefix ? `${prefix}-${index}` : `og-col-${index}`;
}

export function columnId(def: Pick<CompatColDef, 'colId' | 'field'>, index: number, prefix = ''): string {
  return def.colId ?? def.field ?? fallbackColumnId(prefix, index);
}
