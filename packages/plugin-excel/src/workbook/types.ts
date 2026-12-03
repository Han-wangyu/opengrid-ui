import type { CellValue } from '@opengrid-ui/core/engine';

export interface WorkbookStyle {
  bold?: boolean;
  fontColor?: string;
  fillColor?: string;
  align?: 'left' | 'center' | 'right';
  numberFormat?: string;
}

export interface WorkbookCell {
  value: CellValue;
  style?: string;
}

export interface ExportColumn {
  id: string;
  header: string;
  width?: number;
  style?: string;
}

export interface WorkbookSheet {
  name: string;
  columns: readonly ExportColumn[];
  rows: Iterable<readonly (CellValue | WorkbookCell)[]> | AsyncIterable<readonly (CellValue | WorkbookCell)[]>;
  headers?: readonly (readonly (CellValue | WorkbookCell)[])[];
  merges?: readonly string[];
}

export interface WorkbookOptions {
  styles?: Readonly<Record<string, WorkbookStyle>>;
  sink?: WritableStream<Uint8Array>;
  signal?: AbortSignal;
}

export interface WorkbookReadRow {
  sheet: string;
  row: number;
  cells: CellValue[];
}
