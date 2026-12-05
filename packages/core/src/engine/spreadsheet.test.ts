import { expect, it, vi } from 'vitest';
import { createColumnEngine } from './column-engine';
import { commandHistory, patchCommit } from './history';
import type { CellPatch, EditBatch } from './protocol';
import { bounds, clampPoint, fillBounds, navigate, pointIn, repeatIndex, selectRange } from './selection';
import { coerceCell, formatTSV, parseTSV } from './tsv';
import { rangeStats } from './range-stats';

it('extends ranges and supports navigation, clamping and reverse fill', () => {
  const start = { row: 4, column: 1 };
  const end = { row: 2, column: 3 };
  const initial = selectRange([], start, 'extend');
  const added = selectRange(initial, end, 'add');
  const extended = selectRange(added, start, 'extend');
  const window = bounds(extended[1]!);
  expect(window).toEqual({ top: 2, bottom: 4, left: 1, right: 3 });
  expect(pointIn(window, 3, 2)).toBe(true);
  expect(pointIn(window, 1, 2)).toBe(false);
  expect(pointIn(window, 5, 2)).toBe(false);
  expect(pointIn(window, 4, 0)).toBe(false);
  expect(pointIn(window, 4, 5)).toBe(false);
  expect(fillBounds(window, { row: 1, column: 0 })).toEqual({ top: 1, bottom: 4, left: 0, right: 3 });
  expect(repeatIndex(1, 2, 3)).toBe(2);
  expect(selectRange(added, end, 'replace')).toEqual([{ anchor: end, focus: end }]);
  expect(clampPoint({ row: 30, column: -3 }, 10, 8)).toEqual({ row: 9, column: 0 });
  const get = (key: string, modifier = false, backwards = false) => navigate(start, key, 10, 8, 3, modifier, backwards);
  expect(get('ArrowUp')).toEqual({ row: 3, column: 1 });
  expect(get('ArrowUp', true)).toEqual({ row: 0, column: 1 });
  expect(get('ArrowDown')).toEqual({ row: 5, column: 1 });
  expect(get('ArrowDown', true)).toEqual({ row: 9, column: 1 });
  expect(get('ArrowLeft')).toEqual({ row: 4, column: 0 });
  expect(get('ArrowLeft', true)).toEqual({ row: 4, column: 0 });
  expect(get('ArrowRight')).toEqual({ row: 4, column: 2 });
  expect(get('ArrowRight', true)).toEqual({ row: 4, column: 7 });
  expect(get('Home')).toEqual({ row: 4, column: 0 });
  expect(get('Home', true)).toEqual({ row: 0, column: 0 });
  expect(get('End')).toEqual({ row: 4, column: 7 });
  expect(get('End', true)).toEqual({ row: 9, column: 7 });
  expect(get('PageUp')).toEqual({ row: 1, column: 1 });
  expect(get('PageDown')).toEqual({ row: 7, column: 1 });
  expect(get('Enter')).toEqual({ row: 5, column: 1 });
  expect(get('Enter', false, true)).toEqual({ row: 3, column: 1 });
  expect(get('Tab')).toEqual({ row: 4, column: 2 });
  expect(get('Tab', false, true)).toEqual({ row: 4, column: 0 });
  expect(navigate({ row: 0, column: 0 }, 'Tab', 3, 5, 1, false, true)).toBeNull();
  expect(navigate({ row: 2, column: 4 }, 'Tab', 3, 5, 1, false, false)).toBeNull();
  expect(get('Escape')).toBeNull();
});

it('roundtrips TSV with quotes, tabs, multiline values and blank cells', () => {
  const rows = [[1, 'alpha\tbeta', 'a"b', null], [true, 'first\nlast', 'data', '']];
  expect(parseTSV(formatTSV(rows))).toEqual([['1', 'alpha\tbeta', 'a"b', ''], ['true', 'first\nlast', 'data', '']]);
  expect(parseTSV('a\rb\nc\r\n')).toEqual([['a'], ['b'], ['c']]);
  expect(parseTSV('')).toEqual([['']]);
  expect(parseTSV('a"b"')).toEqual([['a"b"']]);
  expect(() => parseTSV('"unterminated')).toThrow('Unclosed quote');
  expect(coerceCell('12.5', 12)).toBe(12.5);
  expect(coerceCell('', 12)).toBeNull();
  expect(coerceCell('', '')).toBe('');
  expect(coerceCell('FALSE', true)).toBe(false);
  expect(coerceCell('true', false)).toBe(true);
  expect(() => coerceCell('no', false)).toThrow('true or false');
  expect(() => coerceCell('no', 32)).toThrow('requires a number');
  expect(() => coerceCell('   ', 32)).toThrow('requires a number');
  expect(rangeStats([12, 25, 'ten', true, '', null, NaN])).toEqual({ count: 5, sum: 37, average: 18.5, min: 12, max: 25 });
  expect(rangeStats(['text', null])).toEqual({ count: 1, sum: 0, average: null, min: null, max: null });
});

it('roundtrips empty single-cell records at the end of a TSV selection', () => {
  const rows = [['North'], [null], ['South'], [''], [null]];
  expect(parseTSV(formatTSV(rows))).toEqual([['North'], [''], ['South'], [''], ['']]);
  expect(parseTSV('North\r\n')).toEqual([['North']]);
});

it('rejects text following a closing TSV quote within a field', () => {
  expect(() => parseTSV('"North"suffix\t2')).toThrow('Unexpected character after quoted TSV field');
  expect(parseTSV('"North"\t2\r\n"South"\t3')).toEqual([['North', '2'], ['South', '3']]);
});

it('batches across columns and versions all history commands', async () => {
  const engine = createColumnEngine();
  await engine.reset({ length: 70, schemaVersion: 1, columns: { x: new Float64Array(70), y: new Float64Array(70) } });
  await engine.view('view', {});
  const edits: EditBatch[] = [];
  const edit = engine.edit;
  engine.edit = async batch => { edits.push(batch); return edit(batch); };
  let revision = 0;
  const commit = patchCommit(engine, { revision: () => revision, schemaVersion: 1, change: ack => { revision = ack.revision; } });
  const history = commandHistory(commit, 1);
  const patches: CellPatch[] = Array.from({ length: 140 }, (_, index) => ({
    rowId: String(Math.floor(index / 2)), columnId: index % 2 === 0 ? 'x' : 'y', value: index + 1,
  }));
  const read = () => engine.window({ viewId: 'view', revision, columnIds: ['x', 'y'], rowRange: [69, 70] });
  await history.undo();
  await history.apply([]);
  await history.apply(patches);
  expect(edits[0]?.mode).toBe('columnar-patch');
  expect((await read()).columns).toEqual({ x: [139], y: [140] });
  await history.undo();
  expect((await read()).columns).toEqual({ x: [0], y: [0] });
  await history.redo();
  expect((await read()).columns).toEqual({ x: [139], y: [140] });
  await history.apply([{ rowId: '69', columnId: 'x', value: 25 }]);
  expect(edits[3]?.mode).toBe('cells');
  await history.undo();
  await history.undo();
  expect((await read()).columns).toEqual({ x: [139], y: [140] });
  await history.apply([{ rowId: '69', columnId: 'y', value: 5 }]);
  await history.redo();
  expect((await read()).columns).toEqual({ x: [139], y: [5] });
  expect(edits.map(batch => batch.baseRevision)).toEqual([0, 1, 2, 3, 4, 5]);
});

it('keeps processing history commands after a rejected edit', async () => {
  const commit = vi.fn().mockRejectedValueOnce(new Error('conflict')).mockResolvedValue({ inverse: [], revision: 1, txId: 'edit' });
  const history = commandHistory(commit);
  const patch = [{ rowId: '0', columnId: 'name', value: 'n' }];
  const a = history.apply(patch);
  const b = history.apply(patch);
  await expect(a).rejects.toThrow('conflict');
  await expect(b).resolves.toBeUndefined();
  expect(commit).toHaveBeenCalledTimes(2);
});
