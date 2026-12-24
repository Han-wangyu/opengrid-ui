import type { OgChooserNode } from '../engine/column-chooser';

// Dialect-neutral leaf descriptor. The compatibility layer maps its own
// column-definition vocabulary onto this shape once per definition commit;
// every feature module below reads only these fields.
export interface OgLeafSeed {
  id: string;
  label: string;
  // Opaque dialect definition, handed back to the dialect for option callbacks
  // and facade accessors without the feature layer interpreting its shape.
  def: unknown;
  // Creation state. Explicit null overrides initial* here, unlike reset state.
  hidden: boolean;
  resetHidden?: boolean;
  width?: number;
  initialWidth?: number;
  minWidth?: number;
  maxWidth?: number;
  pin?: 'left' | 'right';
  resetPin?: 'left' | 'right';
  sort?: 'asc' | 'desc';
  resetSort?: 'asc' | 'desc' | null;
  sortIndex?: number | null;
  // Explicit reactive ColDef fields for a definition commit. Absent means the
  // new definition preserves the state the user chose after initialization.
  definitionHidden?: boolean;
  definitionPin?: 'left' | 'right' | null;
  definitionSort?: 'asc' | 'desc' | null;
  definitionSortIndex?: number | null;
  sortingOrder?: Array<'asc' | 'desc' | null>;
  sortable: boolean;
  movable: boolean;
  pinnable?: boolean;
  lockVisible?: boolean;
  autoSize: boolean;
  menuButtonSuppressed: boolean;
  contextMenuSuppressed: boolean;
  // Opaque chooser parameter overrides declared on the definition.
  chooserParams?: unknown;
}

// A column key accepted from host callers: a plain id, a neutral column
// reference, or a dialect object carrying an id accessor. Unresolvable values
// return undefined rather than throwing, matching inert host behavior.
export interface OgColumnSeeder {
  collectLeaves(defs: unknown): OgLeafSeed[];
  toChooserTree(defs: unknown): OgChooserNode[];
  orderChooserTree?(tree: readonly OgChooserNode[], order: readonly string[]): OgChooserNode[];
  // Layout arrays preserve explicit empty groups; regular definition trees
  // omit groups with no leaf descendants.
  toChooserLayoutTree?(
    defs: unknown, columnDefs?: unknown, resolveField?: (field: string) => string | undefined,
  ): OgChooserNode[];
  hasDefinitionGroups?(defs: unknown): boolean;
  resolveKey(value: unknown): string | undefined;
}

export function resolveKeys(seeder: OgColumnSeeder, values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const out: string[] = [];
  for (const value of values) {
    const key = seeder.resolveKey(value);
    if (key !== undefined) out.push(key);
  }
  return out;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
