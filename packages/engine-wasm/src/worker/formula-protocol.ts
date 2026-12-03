import type { CellValue } from '@opengrid-ui/core/engine';
import { FormulaError } from '../engine/evaluate';
import type { FormulaErrorCode, FormulaValue } from '../engine/evaluate';
import type { createFormulaSheet } from '../engine/sheet';

export type FormulaCells = Readonly<Record<string, CellValue>>;
type WireValue = CellValue | { error: FormulaErrorCode };

export interface FormulaCommand {
  initial?: FormulaCells;
  changes?: FormulaCells;
  read?: { id: string; raw: boolean };
}

export type FormulaReply = {
  ok: true;
  changed: readonly (readonly [string, WireValue])[];
  value: WireValue;
} | { ok: false; message: string };

function encode(value: FormulaValue): WireValue {
  return value instanceof FormulaError ? { error: value.code } : value;
}

export function decodeFormulaValue(value: WireValue): FormulaValue {
  return value !== null && typeof value === 'object' ? new FormulaError(value.error) : value;
}

export function executeFormula(sheet: ReturnType<typeof createFormulaSheet>, { changes, read }: FormulaCommand): FormulaReply {
  const changed = changes ? [...sheet.apply(changes)].map(([id, value]) => [id, encode(value)] as const) : [];
  const value = read ? encode(read.raw ? sheet.raw(read.id) : sheet.get(read.id)) : null;
  return { ok: true, changed, value };
}
