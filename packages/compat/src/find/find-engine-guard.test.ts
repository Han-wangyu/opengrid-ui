import { describe, expect, it, vi } from 'vitest';
import { FindEngine } from './find-engine';
import type { CompatFindChangedEvent, CompatFindOptions, FindModel } from './find-types';
import type { CompatRow } from '../types';

interface Row extends CompatRow {
  id: string;
  a?: string;
}

function harness() {
  const events: CompatFindChangedEvent<Row>[] = [];
  const scrollToRow = vi.fn();
  const engine = new FindEngine<Row>({
    emit: (event) => events.push(event),
    scrollToRow,
  });
  return { engine, events, scrollToRow };
}

function model(rows: Row[], extra: Partial<FindModel<Row>> = {}): FindModel<Row> {
  return {
    columns: [{ colId: 'a', getText: (row: Row) => row.a }],
    center: rows,
    pinnedTop: [],
    pinnedBottom: [],
    ...extra,
  };
}

describe('FindEngine setActive destroy guard', () => {
  it('drops the activation, scroll and dispatch when a bump listener destroys mid-next', () => {
    const { engine, events, scrollToRow } = harness();
    engine.configure({ searchValue: 'alpha' });
    engine.bindModel(model([{ id: '1', a: 'alpha' }, { id: '2', a: 'alpha' }]));
    engine.subscribe(() => engine.destroy());
    engine.next();
    expect(engine.activeMatch).toBeUndefined();
    expect(scrollToRow).not.toHaveBeenCalled();
    // The bump reached the destroying listener before dispatch could run.
    expect(events).toHaveLength(1);
  });

  it('suppresses the active-to-inactive dispatch when a listener destroys on the clear bump', () => {
    const { engine, events } = harness();
    engine.configure({ searchValue: 'alpha' });
    engine.bindModel(model([{ id: '1', a: 'alpha' }]));
    expect(events).toHaveLength(1);
    engine.subscribe(() => engine.destroy());
    engine.commit(null, { findSearchValue: null }, { search: true, options: false });
    expect(engine.totalMatches).toBe(0);
    expect(engine.activeMatch).toBeUndefined();
    // The inactive-state commit bumped (notifying the destroying listener) but
    // never dispatched the transition event onto a destroyed grid.
    expect(events).toHaveLength(1);
  });

  it('suppresses dispatch when the scroll callback destroys the grid mid-activation', () => {
    const { engine, events, scrollToRow } = harness();
    engine.configure({ searchValue: 'alpha' });
    engine.bindModel(model([{ id: '1', a: 'alpha' }, { id: '2', a: 'alpha' }]));
    const baseline = events.length;
    scrollToRow.mockImplementation(() => engine.destroy());
    expect(() => engine.goTo(1)).not.toThrow();
    expect(scrollToRow).toHaveBeenCalledOnce();
    // The post-scroll guard stops the findChanged from leaving a dead grid.
    expect(events).toHaveLength(baseline);
    expect(engine.activeMatch).toBeUndefined();
  });

  it('treats clearActive on a destroyed engine as a no-op', () => {
    const { engine, events } = harness();
    engine.configure({ searchValue: 'alpha' });
    engine.bindModel(model([{ id: '1', a: 'alpha' }]));
    engine.destroy();
    engine.clearActive();
    expect(engine.activeMatch).toBeUndefined();
    expect(events).toHaveLength(1);
  });

  it('clearActive with an armed match clears it and dispatches once', () => {
    const { engine, events } = harness();
    engine.configure({ searchValue: 'alpha' });
    engine.bindModel(model([{ id: '1', a: 'alpha' }]));
    engine.goTo(1);
    expect(engine.activeMatch?.numOverall).toBe(1);
    const before = events.length;
    engine.clearActive();
    expect(engine.activeMatch).toBeUndefined();
    expect(events).toHaveLength(before + 1);
  });
});

describe('FindEngine destruction while user callbacks run', () => {
  it('never resurrects engine state when getFindText destroys the grid during counting', () => {
    const { engine, events } = harness();
    engine.configure({ searchValue: 'alpha' });
    const first: Row = { id: '1', a: 'alpha' };
    const rows: Row[] = [first, { id: '2', a: 'alpha' }];
    const destroyingModel = model(rows, {
      columns: [{
        colId: 'a',
        getText: (row: Row) => {
          engine.destroy();
          return row.a ?? '';
        },
      }],
    });
    expect(() => engine.bindModel(destroyingModel)).not.toThrow();
    // The commit phase after the user callback must not write row references,
    // totals, active flag or the search value back onto a destroyed engine.
    expect(engine.isActive).toBe(false);
    expect(engine.totalMatches).toBe(0);
    expect(engine.searchValue).toBeUndefined();
    expect(engine.activeMatch).toBeUndefined();
    expect(engine.getNumMatches({
      node: { data: first, rowIndex: 0, rowPinned: null },
      column: { colId: 'a' },
    })).toBe(0);
    expect(events).toHaveLength(0);
  });

  it('treats prepare() on a destroyed engine as a no-op', () => {
    const { engine } = harness();
    engine.configure({ searchValue: 'alpha' });
    engine.bindModel(model([{ id: '1', a: 'alpha' }]));
    const versionBefore = engine.getVersion();
    engine.destroy();
    expect(() => engine.prepare(null, { findSearchValue: 'beta' }, {
      search: true,
      options: false,
    })).not.toThrow();
    expect(engine.getVersion()).toBe(versionBefore);
    expect(engine.searchValue).toBeUndefined();
  });

  it('suppresses the inactive dispatch when a bump listener destroys during a synchronous bindModel', () => {
    const { engine, events } = harness();
    engine.configure({});
    engine.subscribe(() => engine.destroy());
    engine.bindModel(model([{ id: '1', a: 'alpha' }]));
    expect(engine.isActive).toBe(false);
    expect(engine.totalMatches).toBe(0);
    // commitInactive bumped into the destroying listener but never dispatched
    // the transition event onto a grid that is already torn down.
    expect(events).toHaveLength(0);
  });

  it('never resurrects a dead engine when findOptions.toJSON() destroys during refresh', () => {
    const { engine, events } = harness();
    let armed = false;
    const makeEvilOptions = () => ({
      caseSensitive: false,
      toJSON() {
        if (armed) engine.destroy();
        return { caseSensitive: false };
      },
    });
    engine.configure({ searchValue: 'alpha', findOptions: makeEvilOptions() });
    const row: Row = { id: '1', a: 'alpha' };
    engine.bindModel(model([row]));
    expect(engine.totalMatches).toBe(1);
    // A fresh options reference bypasses the jsonEquals identity short-circuit,
    // so the toJSON hook fires inside refresh() after the entry guard but
    // before the commit-phase writes.
    engine.configure({ searchValue: 'alpha', findOptions: makeEvilOptions() });
    armed = true;
    expect(() => engine.refresh(true)).not.toThrow();
    expect(engine.isActive).toBe(false);
    expect(engine.totalMatches).toBe(0);
    expect(engine.searchValue).toBeUndefined();
    expect(engine.activeMatch).toBeUndefined();
    expect(engine.getNumMatches({
      node: { data: row, rowIndex: 0, rowPinned: null },
      column: { colId: 'a' },
    })).toBe(0);
    // The initial bind emitted once; the aborted refresh must not dispatch or
    // park any notification onto the destroyed engine.
    expect(events).toHaveLength(1);
  });

  it('keeps the last good commit when findOptions.toJSON() throws before the commit phase', () => {
    const { engine } = harness();
    // First commit is case-insensitive: the capitalized value still matches.
    engine.configure({ searchValue: 'alpha' });
    engine.bindModel(model([{ id: '1', a: 'Alpha' }]));
    const cell = {
      node: { data: { id: '1', a: 'Alpha' }, rowIndex: 0, rowPinned: null },
      column: { colId: 'a' },
      value: 'Alpha',
    };
    expect(engine.getParts(cell).some((part) => part.match)).toBe(true);
    const throwingSensitiveOptions = {
      caseSensitive: true,
      toJSON() {
        throw new Error('json boom');
      },
    };
    engine.configure({ searchValue: 'alpha', findOptions: throwingSensitiveOptions });
    expect(() => engine.refresh(true)).toThrow('json boom');
    // A pre-commit throw must not leave the sensitive caseFormat or any other
    // field half-installed: parts still resolve against the last good commit.
    expect(engine.getParts(cell).some((part) => part.match)).toBe(true);
    expect(engine.searchValue).toBe('alpha');
    expect(engine.isActive).toBe(true);
    expect(engine.totalMatches).toBe(1);
    expect(engine.activeMatch).toBeUndefined();
  });
});

describe('FindEngine pinned navigation routing', () => {
  it('activates bottom-pinned matches through the bottom row index without scrolling', () => {
    const { engine, scrollToRow } = harness();
    const pinned: Row[] = [{ id: 'b1', a: 'alpha' }];
    engine.configure({ searchValue: 'alpha' });
    engine.bindModel(model([], { pinnedBottom: pinned }));
    engine.next();
    expect(engine.activeMatch?.node).toEqual({ data: pinned[0], rowIndex: 0, rowPinned: 'bottom' });
    expect(engine.activeMatch?.numOverall).toBe(1);
    expect(scrollToRow).not.toHaveBeenCalled();
  });
});

describe('FindEngine active match with a vanished anchor', () => {
  it('clears the preserved active match when its row disappears on rebind', () => {
    const { engine } = harness();
    const rows: Row[] = [{ id: '1', a: 'alpha' }, { id: '2', a: 'alpha' }];
    engine.configure({ searchValue: 'alpha' });
    engine.bindModel(model(rows));
    engine.goTo(2);
    expect(engine.activeMatch?.node.data).toBe(rows[1]);
    // A later model no longer contains the anchored row: resetActiveMatch
    // exhausts the container walk and returns undefined instead of pinning
    // the event to a ghost node.
    engine.bindModel(model([{ id: '1', a: 'alpha' }]));
    expect(engine.totalMatches).toBe(1);
    expect(engine.activeMatch).toBeUndefined();
  });
});

describe('FindEngine pre-compute reentry cannot be overwritten by stale outer state', () => {
  it('lets a reentrant commit made from the toJSON window win the final engine state', () => {
    const { engine, events } = harness();
    let armed = false;
    const makeOptions = () => ({
      caseSensitive: false,
      toJSON() {
        if (armed) {
          armed = false;
          engine.commit(null, { findSearchValue: 'beta' }, { search: true, options: false });
        }
        return { caseSensitive: false };
      },
    });
    engine.configure({ searchValue: 'alpha', findOptions: makeOptions() });
    engine.bindModel(model([{ id: '1', a: 'alpha' }, { id: '2', a: 'beta beta' }]));
    expect(engine.totalMatches).toBe(1);
    const eventsBefore = events.length;
    // Fresh reference so the identity short-circuit cannot skip the stringify
    // window where the reentrant commit fires.
    engine.configure({ searchValue: 'alpha', findOptions: makeOptions() });
    armed = true;
    engine.refresh(true);
    // The nested 'beta' commit is the latest write: the outer refresh counted
    // against 'alpha' and must abandon its stale containers instead of
    // overwriting the committed 'beta' state.
    expect(engine.searchValue).toBe('beta');
    expect(engine.totalMatches).toBe(2);
    expect(events).toHaveLength(eventsBefore + 1);
    expect(events[events.length - 1]?.findSearchValue).toBe('beta');
  });

  it('keeps the reentrant commit made from a getFindText callback as the final state', () => {
    const { engine } = harness();
    let armed = false;
    engine.configure({ searchValue: 'alpha' });
    const rows: Row[] = [{ id: '1', a: 'alpha' }, { id: '2', a: 'beta beta' }];
    engine.bindModel(model(rows, {
      columns: [{
        colId: 'a',
        getText: (row: Row) => {
          if (armed) {
            armed = false;
            engine.commit(null, { findSearchValue: 'beta' }, { search: true, options: false });
          }
          return row.a ?? '';
        },
      }],
    }));
    expect(engine.totalMatches).toBe(1);
    armed = true;
    engine.refresh(true);
    expect(engine.searchValue).toBe('beta');
    expect(engine.totalMatches).toBe(2);
  });

  it('rolls modelState back when a bindModel refresh throws and self-heals on same-model retry', () => {
    const { engine } = harness();
    let throwNow = false;
    engine.configure({ searchValue: 'alpha' });
    const first: Row = { id: '1', a: 'alpha' };
    engine.bindModel(model([first]));
    expect(engine.totalMatches).toBe(1);
    const second: Row = { id: '2', a: 'alpha alpha' };
    // The throw rides the getFindText window, which fires on every refresh
    // regardless of option-reference identity.
    const nextModel = model([second], {
      columns: [{
        colId: 'a',
        getText: (row: Row) => {
          if (throwNow) throw new Error('bind boom');
          return row.a ?? '';
        },
      }],
    });
    throwNow = true;
    expect(() => engine.bindModel(nextModel)).toThrow('bind boom');
    // The failed swap must restore the previous model while the containers
    // stay on the last good commit.
    expect(engine.resolveNode(first)).not.toBeNull();
    expect(engine.resolveNode(second)).toBeNull();
    expect(engine.totalMatches).toBe(1);
    // A same-reference retry now rebinds for real instead of being swallowed
    // by the identity short-circuit on the torn modelState.
    throwNow = false;
    engine.bindModel(nextModel);
    expect(engine.resolveNode(second)).not.toBeNull();
    expect(engine.totalMatches).toBe(2);
  });

  it('refreshes same-reference cyclic findOptions without a stringify throw', () => {
    const { engine } = harness();
    const cyclic: CompatFindOptions & { self?: unknown } = { caseSensitive: false };
    cyclic.self = cyclic;
    engine.configure({ searchValue: 'alpha', findOptions: cyclic });
    engine.bindModel(model([{ id: '1', a: 'alpha' }]));
    expect(() => engine.refresh(true)).not.toThrow();
    expect(engine.totalMatches).toBe(1);
    expect(engine.searchValue).toBe('alpha');
  });
});
