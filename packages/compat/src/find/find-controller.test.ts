import { describe, expect, it, vi } from 'vitest';
import type { CompatGridApi, CompatGridOptions, CompatRow } from '../types';
import { FindController } from './find-controller';

interface Row extends CompatRow {
  id: string;
  a?: string;
  b?: string;
}

const api = { gridId: 'api' } as unknown as CompatGridApi;

function controller(options: CompatGridOptions<Row> = {}) {
  const events: Array<Record<string, unknown>> = [];
  const emitEvent = vi.fn((type: string, props: Record<string, unknown>) => {
    events.push({ type, ...props });
    return true;
  });
  const emitOption = vi.fn();
  const scrollToRow = vi.fn();
  const find = new FindController<Row>({
    options, api, emit: emitEvent, emitOption, scroll: scrollToRow,
  });
  const rows: Row[] = [
    { id: '1', a: 'Alpha' },
    { id: '2', a: 'Baltic', b: 'pal' },
  ];
  find.engine.bindModel({
    columns: [
      { colId: 'a', getText: (row: Row) => row.a },
      { colId: 'b', getText: (row: Row) => row.b },
    ],
    center: rows,
    pinnedTop: [],
    pinnedBottom: [],
  });
  return { find, events, emitEvent, emitOption, scrollToRow, rows };
}

describe('FindController', () => {
  it('seeds an initial search value and refreshes through the synchronous constructor bind', () => {
    const emitEvent = vi.fn();
    const find = new FindController<Row>({
      options: { findSearchValue: 'al' },
      api,
      emit: emitEvent,
      scroll: vi.fn(),
    });
    // Constructor bind runs against an empty initial model; upstream
    // dispatchFindChanged fires on every refresh, so the zero-match refresh
    // still emits once before any external bindModel call.
    expect(emitEvent).toHaveBeenCalledOnce();
    find.engine.bindModel({
      columns: [{ colId: 'a', getText: (row: Row) => row.a }],
      center: [{ id: '1', a: 'Baltic' }],
      pinnedTop: [],
      pinnedBottom: [],
    });
    expect(find.engine.totalMatches).toBe(1);
    expect(emitEvent).toHaveBeenCalledTimes(2);
  });

  it('counts initial matches synchronously so the api is correct before React mounts', () => {
    const emitEvent = vi.fn();
    const find = new FindController<Row>({
      options: {
        findSearchValue: 'al',
        columnDefs: [{ field: 'a' }, { field: 'b' }],
        rowData: [
          { id: '1', a: 'Alpha' },
          { id: '2', a: 'Baltic' },
          { id: '3', b: 'pal' },
        ],
      },
      api,
      emit: emitEvent,
      scroll: vi.fn(),
    });
    expect(find.engine.isActive).toBe(true);
    expect(find.engine.totalMatches).toBe(3);
  });

  it('updates the search through setGridOption and keeps a live option snapshot', () => {
    const { find, events } = controller();
    find.setGridOption('findSearchValue', 'al');
    expect(find.liveOptions.findSearchValue).toBe('al');
    expect(find.engine.totalMatches).toBe(3);
    expect(events).toHaveLength(1);
    expect(events[0]?.type).toBe('findChanged');
    expect(events[0]?.totalMatches).toBe(3);
    expect(events[0]?.api).toBe(api);
  });

  it('clears the search when setGridOption receives a non-string value', () => {
    const { find } = controller({ findSearchValue: 'al' });
    find.engine.bindModel({
      columns: [{ colId: 'a', getText: (row: Row) => row.a }],
      center: [{ id: '1', a: 'Baltic' }],
      pinnedTop: [],
      pinnedBottom: [],
    });
    expect(find.engine.isActive).toBe(true);
    find.setGridOption('findSearchValue', null);
    expect(find.engine.isActive).toBe(false);
    expect('findSearchValue' in find.liveOptions).toBe(false);
  });

  it('routes findOptions updates into the engine case format', () => {
    const { find } = controller();
    find.setGridOption('findSearchValue', 'AL');
    expect(find.engine.totalMatches).toBe(3);
    find.setGridOption('findOptions', { caseSensitive: true });
    expect(find.engine.totalMatches).toBe(0);
    expect(find.liveOptions.findOptions).toEqual({ caseSensitive: true });
  });

  it('updates generic options through updateGridOptions and rejects non-objects', () => {
    const { find } = controller();
    find.updateGridOptions({ rowHeight: 42, findSearchValue: 'al' });
    expect(find.liveOptions.rowHeight).toBe(42);
    expect(find.engine.totalMatches).toBe(3);
    expect(() => find.updateGridOptions(null)).toThrow(/requires an object/);
    expect(() => find.updateGridOptions('nope')).toThrow(/requires an object/);
  });

  it('reads any option back through getGridOption', () => {
    const { find } = controller({ rowHeight: 36 });
    expect(find.getGridOption('rowHeight')).toBe(36);
    find.setGridOption('rowHeight', 48);
    expect(find.getGridOption('rowHeight')).toBe(48);
    expect(find.getGridOption(42)).toBeUndefined();
  });

  it('rejects excluded option keys synchronously', () => {
    const { find } = controller();
    expect(() => find.setGridOption('licenseKey', 'x')).toThrow(/categorically excluded/);
  });

  it('rejects non-string option keys', () => {
    const { find } = controller();
    expect(() => find.setGridOption(42, 'x')).toThrow(/key must be a string/);
  });

  it('hands engine events to both the grid emitter and the option-callback seam', () => {
    const { find, events, emitOption } = controller({ context: { tenant: 't1' } });
    find.setGridOption('findSearchValue', 'al');
    expect(emitOption).toHaveBeenCalledOnce();
    const payload = emitOption.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(payload.type).toBe('findChanged');
    expect(payload.api).toBe(api);
    expect(payload.context).toEqual({ tenant: 't1' });
    expect(events[0]?.context).toEqual({ tenant: 't1' });
  });

  it('notifies version subscribers on every engine bump', () => {
    const { find } = controller();
    const listener = vi.fn();
    const unsubscribe = find.subscribe(listener);
    find.setGridOption('findSearchValue', 'al');
    find.engine.next();
    expect(listener).toHaveBeenCalled();
    unsubscribe();
    const calls = listener.mock.calls.length;
    find.engine.next();
    expect(listener).toHaveBeenCalledTimes(calls);
  });

  it('coalesces a multi-key updateGridOptions batch into one engine refresh', () => {
    const { find, events } = controller();
    find.setGridOption('findSearchValue', 'AL');
    expect(events).toHaveLength(1);
    find.updateGridOptions({
      findSearchValue: 'al',
      findOptions: { caseSensitive: false },
      rowHeight: 42,
    });
    // Exactly one findChanged for the whole batch, carrying the recomputed count.
    expect(events).toHaveLength(2);
    expect(events[1]?.totalMatches).toBe(3);
    expect(find.liveOptions.rowHeight).toBe(42);
  });

  it('re-renders subscribers for generic option keys without firing findChanged', () => {
    const { find, events } = controller();
    const listener = vi.fn();
    const unsubscribe = find.subscribe(listener);
    find.setGridOption('rowHeight', 42);
    expect(listener).toHaveBeenCalledOnce();
    expect(events).toHaveLength(0);
    unsubscribe();
  });

  it('guards excluded keys nested inside columnDefs updates', () => {
    const { find } = controller();
    expect(() => find.updateGridOptions({
      columnDefs: [{ field: 'a', children: [{ field: 'b', watermark: true }] }],
    })).toThrow(/categorically excluded/);
    expect(find.liveOptions.columnDefs).toBeUndefined();
  });

  it('goes silent after destroy: option calls no-op and subscribers never fire again', () => {
    const { find, events } = controller();
    const listener = vi.fn();
    const unsubscribe = find.subscribe(listener);
    find.destroy();
    find.setGridOption('findSearchValue', 'al');
    find.updateGridOptions({ rowHeight: 99 });
    expect(events).toHaveLength(0);
    expect(listener).not.toHaveBeenCalled();
    expect(find.liveOptions.rowHeight).toBeUndefined();
    expect(find.engine.isActive).toBe(false);
    unsubscribe();
  });

  it('skips every reaction when the same search string is re-applied', () => {
    const { find, events } = controller();
    find.setGridOption('findSearchValue', 'al');
    find.engine.goTo(1);
    // goTo dispatches its own findChanged; baseline after it so the replay
    // assertion measures only the re-applied option.
    const baseline = events.length;
    const active = find.engine.activeMatch;
    const version = find.getVersion();
    // v37 gos skips string-equal property changes: no refresh, no event, and
    // the active match survives instead of being reset.
    find.setGridOption('findSearchValue', 'al');
    expect(events).toHaveLength(baseline);
    expect(find.getVersion()).toBe(version);
    expect(find.engine.activeMatch).toBe(active);
    find.updateGridOptions({ findSearchValue: 'al' });
    expect(events).toHaveLength(baseline);
  });

  it('fires the clear once and stays silent on a repeated null clear', () => {
    const { find, events } = controller();
    find.setGridOption('findSearchValue', 'al');
    find.setGridOption('findSearchValue', null);
    expect(events).toHaveLength(2);
    expect(find.engine.isActive).toBe(false);
    // A second null is force-fired upstream but the inactive branch dispatches
    // only on the active-to-inactive transition, so no extra findChanged.
    find.setGridOption('findSearchValue', null);
    expect(events).toHaveLength(2);
  });

  it('rebinds the model synchronously when rowData changes and reads fresh totals', () => {
    const { find, events } = controller();
    find.setGridOption('findSearchValue', 'al');
    expect(events).toHaveLength(1);
    find.updateGridOptions({ rowData: [{ id: '9', a: 'Alamo' }], columnDefs: [{ field: 'a' }, { field: 'b' }] });
    expect(find.engine.totalMatches).toBe(1);
    expect(events).toHaveLength(2);
    expect(events[1]?.totalMatches).toBe(1);
  });

  it('coalesces rowData plus search into one event carrying the new totals', () => {
    const { find, events } = controller();
    find.updateGridOptions({
      rowData: [{ id: '9', a: 'Alamo' }],
      columnDefs: [{ field: 'a' }, { field: 'b' }],
      findSearchValue: 'al',
    });
    expect(events).toHaveLength(1);
    expect(events[0]?.totalMatches).toBe(1);
    expect(find.engine.totalMatches).toBe(1);
  });

  it('rebinds on columnDefs and pinned row changes with one event each', () => {
    const { find, events } = controller();
    find.setGridOption('findSearchValue', 'al');
    find.updateGridOptions({
      rowData: [{ id: '1', a: 'Alpha' }],
      columnDefs: [{ field: 'a' }, { field: 'b' }],
    });
    expect(events).toHaveLength(2);
    expect(find.engine.totalMatches).toBe(1);
    find.setGridOption('pinnedTopRowData', [{ id: 'p', a: 'Alamo' }]);
    expect(events).toHaveLength(3);
    expect(find.engine.totalMatches).toBe(2);
  });

  it('treats context as presentation-only while the search stays active', () => {
    const { find, events } = controller();
    find.setGridOption('findSearchValue', 'al');
    find.engine.goTo(1);
    const baseline = events.length;
    const active = find.engine.activeMatch;
    const listener = vi.fn();
    const unsubscribe = find.subscribe(listener);
    find.setGridOption('context', { tenant: 't2' });
    expect(events).toHaveLength(baseline);
    expect(find.engine.activeMatch).toBe(active);
    expect(listener).toHaveBeenCalledOnce();
    unsubscribe();
  });

  it('notifies each subscription exactly once per bump or option commit', () => {
    const { find } = controller();
    const listener = vi.fn();
    const unsubscribeFirst = find.subscribe(listener);
    const unsubscribeSecond = find.subscribe(listener);
    find.setGridOption('findSearchValue', 'al');
    // Two independent wrapper subscriptions, one call each — never the old
    // double-notification where one bump reached both internal channels.
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribeFirst();
    const calls = listener.mock.calls.length;
    find.setGridOption('rowHeight', 30);
    expect(listener).toHaveBeenCalledTimes(calls + 1);
    unsubscribeSecond();
  });

  it('handles undefined search writes, non-object findOptions and late subscribe', () => {
    const { find, events } = controller();
    find.setGridOption('findSearchValue', 'al');
    find.setGridOption('findSearchValue', undefined);
    expect(find.engine.isActive).toBe(false);
    expect(events).toHaveLength(2);
    const baseline = events.length;
    find.setGridOption('findSearchValue', undefined);
    expect(events).toHaveLength(baseline);
    find.setGridOption('findOptions', 'not-an-object' as never);
    expect(find.liveOptions.findOptions).toBe('not-an-object');
    find.destroy();
    const unsubscribe = find.subscribe(() => undefined);
    expect(() => unsubscribe()).not.toThrow();
  });

  it('still routes the option seam when the emitter destroys the grid mid-dispatch', () => {
    const emitOption = vi.fn();
    let find: FindController<Row>;
    const emitEvent = vi.fn(() => {
      find.destroy();
      return true;
    });
    find = new FindController<Row>({
      options: {},
      api,
      emit: emitEvent,
      emitOption,
      scroll: vi.fn(),
    });
    find.setGridOption('findSearchValue', 'al');
    expect(emitEvent).toHaveBeenCalledOnce();
    // Destroy-time liveness is the bus's responsibility: the controller still
    // hands both channels over instead of gating the option one itself.
    expect(emitOption).toHaveBeenCalledOnce();
    expect(find.engine.isActive).toBe(false);
  });
});
