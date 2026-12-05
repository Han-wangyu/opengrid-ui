import type { ReactNode } from 'react';
import type { CellPatch, CellValue } from '../engine/protocol';
import type { PatchCommit } from '../engine/history';
import type { CellPoint, CellRange, RangeBounds } from '../engine/selection';

export interface SheetLabels {
  editor: string;
  fill: string;
  copy: string;
  undo: string;
  redo: string;
  count: string;
  sum: string;
  average: string;
  min: string;
  max: string;
}

export interface SheetMenuItem {
  id: string;
  label: string;
  action(point: CellPoint, selections: readonly CellRange[], context?: SheetMenuContext): void;
}

export interface SheetMenuContext {
  readSelection(): Promise<CellSelectionSnapshot | undefined>;
}

export interface CellSelectionSnapshot {
  range: RangeBounds;
  columnIds: readonly string[];
  values: readonly (readonly CellValue[])[];
  rowIndices?: readonly number[];
}

export interface CellEditorContext<T> {
  row: T;
  columnId: string;
  value: CellValue;
  initialText: string | undefined;
  label: string;
  save(value: CellValue): void;
  cancel(): void;
}

export interface CellPasteContext<T> {
  row: T;
  columnId: string;
  text: string;
  previous: CellValue;
}

export interface SpreadsheetOptions<T> {
  value(row: T, columnId: string): CellValue;
  commit: PatchCommit;
  renderEditor?(context: CellEditorContext<T>): ReactNode;
  parsePaste?(context: CellPasteContext<T>): CellValue;
  canEdit?(row: T, columnId: string): boolean;
  validate?(change: CellPatch): string | boolean | undefined | Promise<string | boolean | undefined>;
  selections?: readonly CellRange[];
  defaultSelections?: readonly CellRange[];
  onSelectionChange?(selections: readonly CellRange[]): void;
  onError?(error: unknown): void;
  labels?: Partial<SheetLabels>;
  contextMenu?: readonly SheetMenuItem[];
  statusBar?: boolean | 'source';
}

export const sheetLabels: SheetLabels = {
  editor: 'Edit cell', fill: 'Fill selection', copy: 'Copy', undo: 'Undo', redo: 'Redo',
  count: 'Count', sum: 'Sum', average: 'Average', min: 'Min', max: 'Max',
};
