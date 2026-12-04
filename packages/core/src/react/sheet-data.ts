import { useMemo } from 'react';
import { createHistory } from '../engine/history';
import type { PatchCommit } from '../engine/history';
import type { CellPatch, CellValue, ViewportRange } from '../engine/protocol';
import { createRangeStats } from '../engine/range-stats';
import { bounds, pointIn, repeatIndex } from '../engine/selection';
import type { CellPoint, CellRange, RangeBounds } from '../engine/selection';
import { dataBounds } from '../engine/sheet-rows';
import type { SheetRowOrder } from '../engine/sheet-rows';
import { coerceCell, parseTSV } from '../engine/tsv';
import type { CellSelectionSnapshot } from './sheet-types';
import type { GridProps, GridRow } from './types';

const SUMMARY_BLOCK_CELLS = 32_768;
const SUMMARY_MAIN_THREAD_MS = 8;

export function useSheetData<T>(props: GridProps<T>, columns: readonly string[], visualLength: number, order: SheetRowOrder | undefined) {
  const history = useMemo(() => createHistory(), [!!props.spreadsheet]);
  const length = order?.length ?? visualLength;

  function selectionRange(range: RangeBounds): ViewportRange {
    return { rowRange: [range.top, range.bottom + 1], columnIds: columns.slice(range.left, range.right + 1) };
  }

  async function read({ rowRange: [start, end], columnIds }: ViewportRange) {
    if (props.source) return props.source.read(start, end, columnIds);
    const rows = props.rows ?? [];
    if (order) {
      return Array.from({ length: end - start }, (_, offset) => {
        const index = order.at(start + offset);
        const value = rows[index]!;
        return { id: props.getRowId(value, index), value };
      });
    }
    return rows.slice(start, end).map((value, index) => ({
      id: props.getRowId(value, start + index), value,
    }));
  }

  async function snapshot(range: RangeBounds): Promise<CellSelectionSnapshot> {
    const projected = dataBounds(range, order);
    const query = selectionRange(projected);
    const rows = await read(query);
    return {
      range, columnIds: query.columnIds,
      values: rows.map(row => query.columnIds.map(id => props.spreadsheet!.value(row.value, id))),
      ...(order && { rowIndices: rows.map((_, index) => order.at(projected.top + index)) }),
    };
  }

  const values = async (range: RangeBounds) => (await snapshot(range)).values;

  async function summarize(ranges: readonly RangeBounds[], signal: AbortSignal) {
    const options = props.spreadsheet!;
    const queries = ranges.map(range => selectionRange(dataBounds(range, order)));
    if (options.statusBar === 'source' && props.source?.summarize) return props.source.summarize(queries);

    const stats = createRangeStats();
    let started = performance.now();
    for (const { rowRange: [from, to], columnIds } of queries) {
      if (!columnIds.length) continue;
      const block = Math.max(1, Math.floor(SUMMARY_BLOCK_CELLS / columnIds.length));
      for (let start = Math.max(0, from); start < Math.min(length, to); start += block) {
        if (signal.aborted) return;
        if (performance.now() - started >= SUMMARY_MAIN_THREAD_MS) {
          await new Promise<void>(resolve => setTimeout(resolve, 0));
          if (signal.aborted) return;
          started = performance.now();
        }
        const rows = await read({ rowRange: [start, Math.min(length, to, start + block)], columnIds });
        if (signal.aborted) return;
        for (const row of rows) for (const id of columnIds) stats.add(options.value(row.value, id));
      }
    }
    return stats.result();
  }

  const options = props.spreadsheet!;
  const submit: PatchCommit = patches => options.commit(patches);
  async function validate(change: CellPatch) {
    const error = await options.validate?.(change);
    if (typeof error === 'string' || error === false) throw new Error(typeof error === 'string' ? error : 'Cell validation failed');
  }

  function applyRange(
    range: RangeBounds,
    update: (point: CellPoint, prior: CellValue, at: (row: number, column: number) => CellValue | undefined) => CellValue | undefined,
  ) {
    const query = selectionRange(range);
    // Capture row identities before a preceding edit can reorder the view.
    const captured = read(query);
    void captured.catch(() => {}); // The queue reports read failures when the command runs.
    return history.apply(async readCell => {
      const rows = await captured;
      const patch: CellPatch[] = [];
      function at(row: number, column: number) {
        const entry = rows[row - range.top];
        const id = query.columnIds[column - range.left];
        return entry && id !== undefined ? readCell(String(entry.id), id, options.value(entry.value, id)) : undefined;
      }
      for (const [index, row] of rows.entries()) {
        const rowId = String(row.id);
        for (const [offset, id] of query.columnIds.entries()) {
          const point = { row: range.top + index, column: range.left + offset };
          const previous = readCell(rowId, id, options.value(row.value, id));
          const value = update(point, previous, at);
          if (value === undefined || Object.is(value, previous)) continue;
          if (options.canEdit?.(row.value, id) === false) throw new Error('A selected cell is read-only');
          const change = { rowId, columnId: id, value };
          if (options.validate) await validate(change);
          patch.push(change);
        }
      }
      return patch;
    }, submit);
  }

  async function paste(selections: readonly CellRange[], text: string) {
    const primary = selections[selections.length - 1];
    const input = parseTSV(text);
    if (!primary || !input.length) return;
    const start = dataBounds(bounds(primary), order);
    if (start.top > start.bottom) return;
    const width = input.reduce((max, row) => Math.max(max, row.length), 0);
    const range = {
      ...start,
      bottom: Math.min(length - 1, Math.max(start.bottom, start.top + input.length - 1)),
      right: Math.min(columns.length - 1, Math.max(start.right, start.left + width - 1)),
    };
    return applyRange(range, ({ row, column }, previous) => {
      const text = input[repeatIndex(row, range.top, input.length)]?.[repeatIndex(column, range.left, width)];
      return text === undefined ? undefined : coerceCell(text, previous);
    });
  }

  async function fill(visualSource: RangeBounds, visualDestination: RangeBounds) {
    const source = dataBounds(visualSource, order);
    const destination = dataBounds(visualDestination, order);
    if (source.top > source.bottom) return;
    const width = source.right - source.left + 1;
    const height = source.bottom - source.top + 1;
    return applyRange(destination, ({ row, column }, _, at) => pointIn(source, row, column) ? undefined
      : at(source.top + repeatIndex(row, source.top, height), source.left + repeatIndex(column, source.left, width)));
  }

  async function edit(row: GridRow<T>, id: string, value: CellValue) {
    if (options.canEdit?.(row.value, id) === false) return;
    const rowId = String(row.id);
    return history.apply(async readCell => {
      if (Object.is(readCell(rowId, id, options.value(row.value, id)), value)) return [];
      const change = { rowId, columnId: id, value };
      await validate(change);
      return [change];
    }, submit);
  }

  return { snapshot, values, summarize, paste, fill, edit, undo: () => history.undo(submit), redo: () => history.redo(submit) };
}
