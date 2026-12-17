import { describe, expect, it } from 'vitest';
import type { FindModel } from './find-types';
import {
  containerFor,
  containerOffset,
  countContainerMatches,
  createContainers,
  defaultCaseFormat,
  isSameFindModel,
  jsonEquals,
  rebuildRowIndex,
  rowIndexOf,
  splitFindParts,
} from './find-match';
import type { CompatRow } from '../types';

interface Row extends CompatRow {
  id: string;
}

describe('containerFor and containerOffset pinned routing', () => {
  it('routes every pinned marker to its own container with matching offsets', () => {
    const containers = createContainers<Row>();
    containers.top.numMatches = 2;
    containers.center.numMatches = 3;
    containers.bottom.numMatches = 4;
    expect(containerFor(containers, 'top')).toBe(containers.top);
    expect(containerFor(containers, null)).toBe(containers.center);
    expect(containerFor(containers, 'bottom')).toBe(containers.bottom);
    expect(containerOffset(containers, 'top')).toBe(0);
    expect(containerOffset(containers, null)).toBe(2);
    expect(containerOffset(containers, 'bottom')).toBe(5);
  });

  it('falls back to index 0 for rows absent from a container index', () => {
    const indexes = {
      top: new Map<Row, number>(),
      center: new Map<Row, number>(),
      bottom: new Map<Row, number>(),
    };
    const row: Row = { id: 'x' };
    expect(rowIndexOf(indexes, 'top', row)).toBe(0);
    expect(rowIndexOf(indexes, null, row)).toBe(0);
    expect(rowIndexOf(indexes, 'bottom', row)).toBe(0);
    indexes.center.set(row, 7);
    expect(rowIndexOf(indexes, null, row)).toBe(7);
  });
});

describe('isSameFindModel shape guards', () => {
  const base = (): FindModel<Row> => ({
    columns: [{ colId: 'a', getText: () => null }],
    center: [{ id: '1' }],
    pinnedTop: [],
    pinnedBottom: [],
  });

  it('accepts equal shape and rejects colId or row changes', () => {
    const first = base();
    expect(isSameFindModel(first, { ...first })).toBe(true);
    const renamed = { ...first, columns: [{ colId: 'b', getText: () => null }] };
    expect(isSameFindModel(first, renamed)).toBe(false);
    const otherRows = { ...first, center: [{ id: '2' }] };
    expect(isSameFindModel(first, otherRows)).toBe(false);
    const pinned = { ...first, pinnedTop: [{ id: 'p' }] };
    expect(isSameFindModel(first, pinned)).toBe(false);
    const pinnedBottom = { ...first, pinnedBottom: [{ id: 'q' }] };
    expect(isSameFindModel(first, pinnedBottom)).toBe(false);
  });
});

describe('rebuildRowIndex repeated row identity', () => {
  it('keeps the first rowIndex when one object repeats in the container', () => {
    const map = new Map<Row, number>();
    const duplicated: Row = { id: 'dup' };
    const other: Row = { id: 'other' };
    rebuildRowIndex(map, [duplicated, other, duplicated]);
    expect(map.get(duplicated)).toBe(0);
    expect(map.get(other)).toBe(1);
  });
});

describe('countContainerMatches repeated row identity', () => {
  it('counts the same row object repeated in one container once at its first position', () => {
    const containers = createContainers<Row>();
    const duplicated: Row = { id: 'dup' };
    const columns = [{ colId: 'a', getText: (row: Row) => `text-${row.id}` }];
    countContainerMatches(
      containers.center,
      [duplicated, duplicated, { id: 'other' }],
      columns,
      'text-dup',
      defaultCaseFormat,
    );
    // One match set per object identity: the repeated object contributes once,
    // the distinct second row is counted independently.
    expect(containers.center.numMatches).toBe(1);
    expect(containers.center.nodes).toEqual([duplicated]);
    expect(containers.center.matches.get(duplicated)).toEqual([['a', 1]]);
  });

  it('dedupes a repeated object at its first position even when only a later occurrence matches', () => {
    const containers = createContainers<Row>();
    const duplicated: Row = { id: 'dup' };
    const other: Row = { id: 'other' };
    const columns = [{
      colId: 'a',
      getText: (row: Row, node: { rowIndex: number }) =>
        (node.rowIndex === 0 ? 'miss' : `text-${row.id}`),
    }];
    countContainerMatches(
      containers.center,
      [duplicated, other, duplicated],
      columns,
      'text-dup',
      defaultCaseFormat,
    );
    // Strict first-occurrence-wins: the identity is consumed by index 0 even
    // though that cell does not match, so the index-2 repeat contributes
    // nothing and no match can resolve to a later rowIndex of the same object.
    expect(containers.center.numMatches).toBe(0);
    expect(containers.center.nodes).toEqual([]);
    expect(containers.center.matches.has(duplicated)).toBe(false);
  });

  it('skips identity dedupe across separate containers', () => {
    const containers = createContainers<Row>();
    const shared: Row = { id: 'shared' };
    const columns = [{ colId: 'a', getText: (row: Row) => row.id }];
    countContainerMatches(containers.top, [shared], columns, 'shared', defaultCaseFormat);
    countContainerMatches(containers.center, [shared], columns, 'shared', defaultCaseFormat);
    expect(containers.top.numMatches).toBe(1);
    expect(containers.center.numMatches).toBe(1);
  });
});

describe('splitFindParts missing-needle contract', () => {
  it('returns the display string as a single non-matching part', () => {
    expect(splitFindParts('Alpha', undefined, defaultCaseFormat, 0)).toEqual([{ value: 'Alpha' }]);
    expect(splitFindParts('', undefined, defaultCaseFormat, 0)).toEqual([{ value: '' }]);
  });

  it('renders the whole string as one inert part when the case format resolves to undefined', () => {
    const undefinedFormat = (): string | undefined => undefined;
    expect(splitFindParts('Alpha', 'al', undefinedFormat, 0)).toEqual([{ value: 'Alpha' }]);
  });
});

describe('jsonEquals identity short-circuit', () => {
  it('returns true for the same reference without stringifying a cyclic object', () => {
    const cyclic: Record<string, unknown> = { caseSensitive: false };
    cyclic.self = cyclic;
    expect(jsonEquals(cyclic, cyclic)).toBe(true);
  });

  it('keeps literal equality semantics for distinct references', () => {
    expect(jsonEquals({ caseSensitive: false }, { caseSensitive: false })).toBe(true);
    expect(jsonEquals({ caseSensitive: true }, { caseSensitive: false })).toBe(false);
    expect(jsonEquals(undefined, undefined)).toBe(true);
    expect(jsonEquals(null, undefined)).toBe(true);
  });
});
