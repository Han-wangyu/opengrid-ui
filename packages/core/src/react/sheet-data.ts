import { useMemo, useRef } from 'react';
import { commandHistory } from '../engine/history';
import type { CellPatch, CellValue, ViewportRange } from '../engine/protocol';
import { createRangeStats } from '../engine/range-stats';
import { bounds, pointIn, repeatIndex } from '../engine/selection';
import type { CellPoint, CellRange, RangeBounds } from '../engine/selection';
import { coerceCell } from '../engine/tsv';
import type { CellSelectionSnapshot } from './sheet-types';
import type { GridProps, GridRow } from './types';

const SUMMARY_BLOCK_CELLS = 32_768;
const SUMMARY_MAIN_THREAD_MS = 8;

export function useSheetData<T>(props: GridProps<T>, columns: readonly string[], length: number) {
  const config = useRef(props.spreadsheet);
  config.current = props.spreadsheet;
  const history = useMemo(() => commandHistory(patches => config.current!.commit(patches)), [!!props.spreadsheet]);

  function selectionRange(range: RangeBounds): ViewportRange {
    return { rowRange: [range.top, range.bottom + 1], columnIds: columns.slice(range.left, range.right + 1) };
  }

  async function read({ rowRange: [start, end], columnIds }: ViewportRange) {
    if (props.source) return props.source.read(start, end, columnIds);
    return (props.rows ?? []).slice(start, end).map((value, index) => ({
      id: props.getRowId(value, start + index), value,
    }));
  }

  async function snapshot(range: RangeBounds): Promise<CellSelectionSnapshot> {
    const query = selectionRange(range);
    const rows = await read(query);
    return {
      range, columnIds: query.columnIds,
      values: rows.map(row => query.columnIds.map(id => props.spreadsheet!.value(row.value, id))),
    };
  }

  const values = async (range: RangeBounds) => (await snapshot(range)).values;

  async function summarize(ranges: readonly RangeBounds[], signal: AbortSignal) {
    const options = props.spreadsheet!;
    const queries = ranges.map(selectionRange);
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

  async function patchesFor(
    range: RangeBounds,
    update: (point: CellPoint, prior: CellValue) => CellValue | undefined,
  ): Promise<CellPatch[]> {
    const patch: CellPatch[] = [];
    const query = selectionRange(range);
    const rows = await read(query);
    const options = props.spreadsheet!;
    for (const [index, row] of rows.entries()) {
      for (const [offset, id] of query.columnIds.entries()) {
        const previous = options.value(row.value, id);
        const now = update({ row: range.top + index, column: range.left + offset }, previous);
        if (now === undefined || Object.is(now, previous)) continue;
        if (options.canEdit?.(row.value, id) === false) throw new Error('A selected cell is read-only');
        const change = { rowId: String(row.id), columnId: id, value: now };
        if (options.validate) {
          const error = await options.validate(change);
          if (typeof error === 'string' || error === false) throw new Error(typeof error === 'string' ? error : 'Cell validation failed');
        }
        patch.push(change);
      }
    }
    return patch;
  }

  async function paste(selections: readonly CellRange[], input: readonly (readonly string[])[]) {
    const primary = selections[selections.length - 1];
    if (!primary || !input.length) return;
    const start = bounds(primary);
    const width = input.reduce((max, row) => Math.max(max, row.length), 0);
    const range = {
      ...start,
      bottom: Math.min(length - 1, Math.max(start.bottom, start.top + input.length - 1)),
      right: Math.min(columns.length - 1, Math.max(start.right, start.left + width - 1)),
    };
    return history.apply(await patchesFor(range, ({ row, column }, previous) => {
      const text = input[repeatIndex(row, range.top, input.length)]?.[repeatIndex(column, range.left, width)];
      return text === undefined ? undefined : coerceCell(text, previous);
    }));
  }

  async function fill(source: RangeBounds, destination: RangeBounds) {
    const data = await values(source);
    const width = source.right - source.left + 1;
    return history.apply(await patchesFor(destination, ({ row, column }) => pointIn(source, row, column) ? undefined
      : data[repeatIndex(row, source.top, data.length)]?.[repeatIndex(column, source.left, width)]));
  }

  async function edit(row: GridRow<T>, id: string, value: CellValue) {
    const options = props.spreadsheet!;
    if (options.canEdit?.(row.value, id) === false) return;
    const previous = options.value(row.value, id);
    if (Object.is(previous, value)) return;
    const change = { rowId: String(row.id), columnId: id, value };
    const error = await options.validate?.(change);
    if (typeof error === 'string' || error === false) throw new Error(typeof error === 'string' ? error : 'Cell validation failed');
    return history.apply([change]);
  }

  return { snapshot, values, summarize, paste, fill, edit, undo: history.undo, redo: history.redo };
}
