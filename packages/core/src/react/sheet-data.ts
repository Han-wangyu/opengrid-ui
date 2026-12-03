import { useMemo, useRef } from 'react';
import { commandHistory } from '../engine/history';
import type { CellPatch, CellValue } from '../engine/protocol';
import { bounds, pointIn, repeatIndex } from '../engine/selection';
import type { CellPoint, CellRange, RangeBounds } from '../engine/selection';
import { coerceCell } from '../engine/tsv';
import type { CellSelectionSnapshot } from './sheet-types';
import type { GridProps, GridRow } from './types';

export function useSheetData<T>(props: GridProps<T>, columns: readonly string[], length: number) {
  const config = useRef(props.spreadsheet);
  config.current = props.spreadsheet;
  const history = useMemo(() => commandHistory(patches => config.current!.commit(patches)), [!!props.spreadsheet]);

  function idsFor(range: RangeBounds) {
    return columns.slice(range.left, range.right + 1);
  }

  async function read(range: RangeBounds, columns = idsFor(range)) {
    if (props.source) return props.source.read(range.top, range.bottom + 1, columns);
    return (props.rows ?? []).slice(range.top, range.bottom + 1).map((value, index) => ({
      id: props.getRowId(value, range.top + index), value,
    }));
  }

  async function snapshot(range: RangeBounds): Promise<CellSelectionSnapshot> {
    const columnIds = idsFor(range);
    const rows = await read(range, columnIds);
    return {
      range, columnIds,
      values: rows.map(row => columnIds.map(id => props.spreadsheet!.value(row.value, id))),
    };
  }

  const values = async (range: RangeBounds) => (await snapshot(range)).values;

  async function patchesFor(
    range: RangeBounds,
    update: (point: CellPoint, prior: CellValue) => CellValue | undefined,
  ): Promise<CellPatch[]> {
    const patch: CellPatch[] = [];
    const columnIds = idsFor(range);
    const rows = await read(range, columnIds);
    const options = props.spreadsheet!;
    for (const [index, row] of rows.entries()) {
      for (const [offset, id] of columnIds.entries()) {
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

  return { snapshot, values, paste, fill, edit, undo: history.undo, redo: history.redo };
}
