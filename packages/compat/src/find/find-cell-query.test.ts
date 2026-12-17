import { describe, expect, it } from 'vitest';
import type { CompatRow } from '../types';
import {
  activeMatchNum,
  numMatchesForCell,
  partsForCell,
  resolveNodeByRow,
} from './find-cell-query';
import { containerFor, createContainers, defaultCaseFormat } from './find-match';
import type { CompatFindMatch, CompatFindNode } from './find-types';

interface Row extends CompatRow {
  id: string;
}

const rowIndexes = {
  top: new Map<Row, number>(),
  center: new Map<Row, number>(),
  bottom: new Map<Row, number>(),
};
const topRow: Row = { id: 'top' };
const centerRow: Row = { id: 'center' };
const bottomRow: Row = { id: 'bottom' };
rowIndexes.top.set(topRow, 3);
rowIndexes.center.set(centerRow, 7);
rowIndexes.bottom.set(bottomRow, 1);

describe('resolveNodeByRow', () => {
  it('resolves each container with its own row index and nulls an unknown row', () => {
    expect(resolveNodeByRow(rowIndexes, topRow)).toEqual({ data: topRow, rowIndex: 3, rowPinned: 'top' });
    expect(resolveNodeByRow(rowIndexes, centerRow)).toEqual({ data: centerRow, rowIndex: 7, rowPinned: null });
    expect(resolveNodeByRow(rowIndexes, bottomRow)).toEqual({ data: bottomRow, rowIndex: 1, rowPinned: 'bottom' });
    expect(resolveNodeByRow(rowIndexes, { id: 'ghost' })).toBeNull();
  });
});

describe('activeMatchNum', () => {
  const node: CompatFindNode<Row> = { data: centerRow, rowIndex: 7, rowPinned: null };
  const match: CompatFindMatch<Row> = {
    node,
    column: { colId: 'a' },
    numInMatch: 2,
    numOverall: 4,
  };

  it('answers zero without an active match or on any identity mismatch', () => {
    expect(activeMatchNum(undefined, node, { colId: 'a' })).toBe(0);
    expect(activeMatchNum(match, node, null)).toBe(0);
    expect(activeMatchNum(match, node, { colId: 'b' })).toBe(0);
    expect(activeMatchNum(
      match,
      { data: { id: 'other' }, rowIndex: 0, rowPinned: null },
      { colId: 'a' },
    )).toBe(0);
  });

  it('reports the in-cell match number only for the exact node and column', () => {
    expect(activeMatchNum(match, node, { colId: 'a' })).toBe(2);
  });
});

describe('numMatchesForCell', () => {
  it('reads the per-column count and zeroes unknown rows or columns', () => {
    const containers = createContainers<Row>();
    containerFor(containers, null).matches.set(centerRow, [['a', 2], ['b', 1]]);
    expect(numMatchesForCell(containers, {
      node: { data: centerRow, rowIndex: 7, rowPinned: null },
      column: { colId: 'b' },
    })).toBe(1);
    expect(numMatchesForCell(containers, {
      node: { data: centerRow, rowIndex: 7, rowPinned: null },
      column: { colId: 'zzz' },
    })).toBe(0);
    expect(numMatchesForCell(containers, {
      node: { data: { id: 'ghost' }, rowIndex: 0, rowPinned: null },
      column: { colId: 'a' },
    })).toBe(0);
  });
});

describe('partsForCell', () => {
  const node: CompatFindNode<Row> = { data: centerRow, rowIndex: 7, rowPinned: null };

  it('stringifies nullish values to an empty string instead of "null"', () => {
    expect(partsForCell(undefined, defaultCaseFormat, undefined, {
      value: null as unknown as string,
      node,
      column: { colId: 'a' },
    })).toEqual([{ value: '' }]);
  });

  it('splits matching strings with the active match marker', () => {
    const match: CompatFindMatch<Row> = {
      node,
      column: { colId: 'a' },
      numInMatch: 1,
      numOverall: 1,
    };
    expect(partsForCell('al', defaultCaseFormat, match, {
      value: 'Baltic',
      node,
      column: { colId: 'a' },
    })).toEqual([
      { value: 'B' },
      { value: 'al', match: true, activeMatch: true },
      { value: 'tic' },
    ]);
  });

  it('uses the same double-toString stringification as the counting path', () => {
    // String(value) throws on a toString that returns a non-string primitive
    // object, while the upstream _toString contract applies toString twice.
    const nested = { toString() { return { toString() { return 'nested-hit'; } }; } };
    expect(partsForCell('nested-hit', defaultCaseFormat, undefined, {
      value: nested as unknown as string,
      node,
      column: { colId: 'a' },
    })).toEqual([{ value: 'nested-hit', match: true, activeMatch: false }]);
  });
});
