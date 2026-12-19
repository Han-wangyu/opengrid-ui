import { createRowNumberColumn, type GridColumn } from '@opengrid-ui/core';
import { isRecord } from '../guards';
import type {
  CompatGridApi,
  CompatGridOptions,
  CompatRow,
  CompatRowNumbersOptions,
  CompatRowNumberValueParams,
} from '../types';

// Translates the v37 rowNumbers option into the core synthetic column.
// Only the whitelist props the core renderer can express are consumed; the
// nested option object keeps its index signature so deferred picks (cell
// renderers, tooltips, header components, context-menu tokens) round-trip
// silently, the same way the upstream refresh-overrides whitelist ignores
// keys its current grid cannot host.
export function resolveRowNumbersColumn(
  options: CompatGridOptions,
  api: CompatGridApi,
): GridColumn<CompatRow> | null {
  const setting = options.rowNumbers;
  if (!setting) return null;
  const config: CompatRowNumbersOptions = setting === true || !isRecord(setting) ? {} : setting;
  const rowCount = Array.isArray(options.rowData) ? options.rowData.length : 0;
  const valueGetter = config.valueGetter;
  const valueFormatter = config.valueFormatter;
  // Upstream measures String(rowCount + 1) through the formatter override
  // (data undefined, node null) and fits the column to the result. The preview
  // runs during option normalization (a React render phase), so a throwing
  // formatter must not take down the whole tree; fall back to the default text.
  let fitText: string | undefined;
  if (valueFormatter) {
    const fallback = String(rowCount + 1);
    try {
      fitText = String(valueFormatter({
        data: undefined, node: null, api, context: options.context, value: fallback,
      }) ?? fallback);
    } catch {
      fitText = fallback;
    }
  }
  return createRowNumberColumn<CompatRow>({
    rowCount,
    fitText,
    width: config.width,
    minWidth: config.minWidth,
    maxWidth: config.maxWidth,
    resizable: config.resizable,
    ...((valueGetter || valueFormatter) && {
      // Divergence: v37 supplies the real RowNode (and column/colDef) here;
      // the compat layer has no node model for the synthetic column yet, so
      // node is null and column/colDef are omitted. Documented in
      // docs/parity/row-numbers-notes.md §3.1.
      value: (row: CompatRow, index: number) => {
        const fallbackText = String((index || 0) + 1);
        // A render-phase throw would unmount the whole React root; v37 isolates
        // a failing callback and keeps the column on default 1-based numbering.
        try {
          const valueParams: CompatRowNumberValueParams = {
            data: row, node: null, api, context: options.context,
          };
          const raw = valueGetter ? valueGetter(valueParams) : fallbackText;
          // v37 treats a null/undefined formatter result as "no override" and
          // falls back to the raw value; an empty string is still honored.
          const formatted = valueFormatter
            ? valueFormatter({ ...valueParams, value: raw })
            : undefined;
          const output = formatted ?? raw;
          // v37 cell rendering stringifies any non-null getter/formatter result.
          return output == null ? '' : String(output);
        } catch {
          return fallbackText;
        }
      },
    }),
  });
}
