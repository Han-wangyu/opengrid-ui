import type { Key, ReactNode } from 'react';
import type { GridColumn } from './types';

export const ROW_NUMBER_COLUMN_ID = 'og-Grid-RowNumbersColumn';
export const DEFAULT_ROW_NUMBER_WIDTH = 60;
const ROW_NUMBER_HEADER_LABEL = 'Row Number';
const TANSTACK_DEFAULT_MAX_SIZE = 960;
const TEXT_BASE_PX = 35.75;
const DIGIT_ADVANCE_PX = 8.75;
const BRACKET_ADVANCE_PX = 5.75;
const DEFAULT_GLYPH_ADVANCE_PX = 8;

export interface RowNumberColumnConfig<T> {
  width?: number | undefined;
  minWidth?: number | undefined;
  maxWidth?: number | undefined;
  resizable?: boolean | undefined;
  // Main row-model count; drives the default String(rowCount + 1) fit text.
  rowCount?: number | undefined;
  // Overrides the measured text (e.g. a valueFormatter's largest output).
  fitText?: string | undefined;
  header?: ReactNode | undefined;
  // Defaults to the v37 1-based numbering; an override receives the same
  // per-container (row, index, rowId) triple as every other GridColumn value.
  value?: ((row: T, index: number, rowId?: Key) => ReactNode) | undefined;
  cellClass?: string | undefined;
  headerClass?: string | undefined;
}

type WidthConfig = Pick<RowNumberColumnConfig<unknown>, 'width' | 'minWidth' | 'maxWidth'>;

// v37 autoSize builds a dummy cell carrying the row-number classes and
// DOM-measures its text, which is unavailable at option-normalization time.
// The fractional advances below are calibrated against those measurements
// under the v37 Quartz theme: floor(35.75 + advances) reproduces every
// probed digit count (62/70/79/88/97 for 3-7 digits) and formatter output
// such as "[25]" -> 64. Upstream's clamp order still applies: minWidth and
// the explicit option width are floors, maxWidth is the ceiling.
function measureRowNumberText(text: string): number {
  let advance = 0;
  for (const char of text) {
    if (char >= '0' && char <= '9') advance += DIGIT_ADVANCE_PX;
    else if (char === '[' || char === ']') advance += BRACKET_ADVANCE_PX;
    else advance += DEFAULT_GLYPH_ADVANCE_PX;
  }
  return Math.floor(TEXT_BASE_PX + advance);
}

export function fitRowNumberWidth(
  rowCount: number,
  config: WidthConfig = {},
  text = String(Math.max(0, rowCount) + 1),
): number {
  const minWidth = config.minWidth ?? DEFAULT_ROW_NUMBER_WIDTH;
  const fitted = Math.max(measureRowNumberText(text), minWidth, config.width ?? 0);
  return config.maxWidth !== undefined ? Math.min(fitted, config.maxWidth) : fitted;
}

// Builds the synthetic leading row-numbers column. RTL pinning is not
// supported by the core renderer, so the column is locked left; the locked
// sort/move/resize flags mirror v37's non-overridable ColDef properties.
export function createRowNumberColumn<T>(config: RowNumberColumnConfig<T> = {}): GridColumn<T> {
  const minWidth = config.minWidth ?? DEFAULT_ROW_NUMBER_WIDTH;
  const resizable = config.resizable ?? false;
  const value = config.value ?? ((_row: T, index: number) => String((index || 0) + 1));
  const width = fitRowNumberWidth(
    config.rowCount ?? 0,
    { minWidth, width: config.width, maxWidth: config.maxWidth },
    config.fitText,
  );
  // The table-wide TanStack default maxSize (960) would silently clamp wider
  // fitted widths and cap SizeHandle drags; v37's default column maxWidth is
  // MAX_SAFE_INTEGER, so mirror it whenever the 960 default could bind.
  const maxWidth = config.maxWidth !== undefined
    ? config.maxWidth
    : width > TANSTACK_DEFAULT_MAX_SIZE || resizable ? Number.MAX_SAFE_INTEGER : undefined;
  return {
    id: ROW_NUMBER_COLUMN_ID,
    header: config.header ?? '',
    headerAriaLabel: ROW_NUMBER_HEADER_LABEL,
    pin: 'left',
    sortable: false,
    reorderable: false,
    width,
    minWidth,
    ...(maxWidth !== undefined && { maxWidth }),
    cellClass: config.cellClass ?? 'og-row-number-cell',
    headerClass: config.headerClass ?? 'og-row-number-header',
    cellRole: 'rowheader',
    value,
    ...(!resizable && { tanstack: { enableResizing: false } }),
  };
}
