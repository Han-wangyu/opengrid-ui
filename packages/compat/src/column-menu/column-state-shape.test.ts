import { describe, expect, it } from 'vitest';
import type { OgStateEntry } from '@opengrid-ui/core/column-menu';
import { toApplyRequest, toCompatState } from './column-state-shape';

describe('toCompatState', () => {
  it('maps the neutral id/hidden vocabulary onto colId/hide entries', () => {
    const entries: OgStateEntry[] = [
      { id: 'a', width: 120, pin: 'left', hidden: true, sort: 'asc', sortIndex: 0 },
      { id: 'b', pin: null },
      { id: 'c' },
    ];
    expect(toCompatState(entries)).toEqual([
      { colId: 'a', width: 120, pinned: 'left', hide: true, sort: 'asc', sortIndex: 0 },
      { colId: 'b', pinned: null, hide: false, sort: null, sortIndex: null },
      { colId: 'c', pinned: null, hide: false, sort: null, sortIndex: null },
    ]);
  });

  it('materializes false and null fields required by save/restore round trips', () => {
    const [entry] = toCompatState([{ id: 'x', hidden: false }]);
    expect(entry!).toEqual({
      colId: 'x', pinned: null, hide: false, sort: null, sortIndex: null,
    });
    expect(Object.keys(entry!)).toContain('hide');
    expect(Object.keys(entry!)).toContain('sort');
    expect(Object.keys(entry!)).toContain('sortIndex');
  });

  it('carries sortIndex independently of an active sort direction', () => {
    const [entry] = toCompatState([{ id: 's', sortIndex: 4 }]);
    expect(entry).toEqual({
      colId: 's', pinned: null, hide: false, sort: null, sortIndex: 4,
    });
    expect(toCompatState([{ id: 's', sort: 'desc' }])[0]).toEqual({
      colId: 's', pinned: null, hide: false, sort: 'desc', sortIndex: null,
    });
  });
});

describe('toApplyRequest', () => {
  it('degrades non-record or state-less bags to an empty request', () => {
    expect(toApplyRequest(null)).toEqual({});
    expect(toApplyRequest('nope')).toEqual({});
    expect(toApplyRequest({ state: 'nope' })).toEqual({});
    expect(toApplyRequest({})).toEqual({});
  });

  it('translates v37 state entries and tolerates malformed rows', () => {
    const request = toApplyRequest({
      state: [
        { colId: 'a', width: 90, hide: false, pinned: 'right', sort: 'desc', sortIndex: 1 },
        null,
        { colId: 'b', pinned: null, hide: 'yes' },
      ],
    });
    expect(request.entries).toEqual([
      { id: 'a', width: 90, hidden: false, pin: 'right', sort: 'desc', sortIndex: 1 },
      { id: 'b', hidden: false, pin: null },
    ]);
    expect(request.hasInvalidId).toBe(true);
  });

  it('drops nullish ids without turning them into real string ids', () => {
    const request = toApplyRequest({
      state: [
        { colId: 'undefined', width: 101 },
        { width: 102 },
        { colId: null, width: 103 },
        { colId: 'null', width: 104 },
        { colId: 123, width: 105 },
      ],
    });
    expect(request.entries).toEqual([
      { id: 'undefined', width: 101 },
      { id: 'null', width: 104 },
      { id: '123', width: 105 },
    ]);
    expect(request.hasInvalidId).toBe(true);
  });

  it('preserves an explicit null sort so applyColumnState clears it', () => {
    const request = toApplyRequest({ state: [{ colId: 'a', sort: null }] });
    expect(request.entries).toEqual([{ id: 'a', sort: null }]);
  });

  it('preserves an explicit null sortIndex separately from an omitted one', () => {
    const request = toApplyRequest({
      state: [{ colId: 'a', sort: 'asc', sortIndex: null }, { colId: 'b', sort: 'asc' }],
    });
    expect(request.entries).toEqual([
      { id: 'a', sort: 'asc', sortIndex: null },
      { id: 'b', sort: 'asc' },
    ]);
  });

  it('maps boolean pinned values to left and unpinned', () => {
    const request = toApplyRequest({
      state: [{ colId: 'a', pinned: true }, { colId: 'b', pinned: false }],
      defaultState: { pinned: false },
    });
    expect(request.entries).toEqual([
      { id: 'a', pin: 'left' },
      { id: 'b', pin: null },
    ]);
    expect(request.defaultState).toEqual({ pin: null });
  });

  it('normalizes invalid pin values and preserves invalid sort as an own undefined field', () => {
    const request = toApplyRequest({
      state: [{ colId: 'a', pinned: 'top', sort: 'sideways' }],
      defaultState: { pinned: '', sort: false },
    });
    expect(request.entries).toStrictEqual([{ id: 'a', pin: null, sort: undefined }]);
    expect(request.defaultState).toStrictEqual({ pin: null, sort: undefined });
  });

  it('ignores the unsupported bag-level columnOrder field', () => {
    const request = toApplyRequest({
      state: [{ colId: 'a', width: 120 }],
      applyOrder: true,
      columnOrder: ['c', 'a', 'b'],
    });
    expect(request).toEqual({
      entries: [{ id: 'a', width: 120 }], applyOrder: true,
    });
  });

  it('ignores unsupported bag-level visibility and pinning buckets', () => {
    const request = toApplyRequest({
      state: [],
      columnVisibility: { a: true, b: false, c: 1 },
      columnPinning: { left: ['a'], right: ['b'] },
    });
    expect(request).toEqual({ entries: [] });
  });

  it('coerces non-nullish widths and preserves explicit null width placeholders', () => {
    const request = toApplyRequest({
      state: [
        { colId: 'a', width: '170' },
        { colId: 'b', width: '   ' },
        { colId: 'c', width: true },
        { colId: 'd', width: false },
        { colId: 'e', width: null },
        { colId: 'f', width: undefined },
      ],
      defaultState: { width: '180' },
    });
    expect(request.entries).toEqual([
      { id: 'a', width: 170 },
      { id: 'b', width: 0 },
      { id: 'c', width: 1 },
      { id: 'd', width: 0 },
      { id: 'e', width: null },
      { id: 'f' },
    ]);
    expect(request.defaultState).toEqual({ width: 180 });
  });

  it('translates defaultState and allows it without a state array', () => {
    const withState = toApplyRequest({
      state: [{ colId: 'a', sort: 'asc' }],
      defaultState: { sort: null, sortIndex: 3, hide: true, pinned: 'right', width: 111 },
    });
    expect(withState.defaultState).toEqual({
      sort: null, sortIndex: 3, hidden: true, pin: 'right', width: 111,
    });
    expect(toApplyRequest({ defaultState: { sort: null } })).toEqual({
      entries: [],
      defaultState: { sort: null },
    });
  });
});
