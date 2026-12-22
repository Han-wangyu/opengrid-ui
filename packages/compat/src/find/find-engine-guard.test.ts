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
    s: scrollToRow,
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
    engine.j({ searchValue: 'alpha' });
    engine.b(model([{ id: '1', a: 'alpha' }, { id: '2', a: 'alpha' }]));
    engine.U(() => engine.D());
    engine.next();
    expect(engine.B).toBeUndefined();
    expect(scrollToRow).not.toHaveBeenCalled();
    // The bump reached the destroying listener before dispatch could run.
    expect(events).toHaveLength(1);
  });

  it('suppresses the active-to-inactive dispatch when a listener destroys on the clear bump', () => {
    const { engine, events } = harness();
    engine.j({ searchValue: 'alpha' });
    engine.b(model([{ id: '1', a: 'alpha' }]));
    expect(events).toHaveLength(1);
    engine.U(() => engine.D());
    engine.u(null, { findSearchValue: null }, { s: true, o: false });
    expect(engine.T).toBe(0);
    expect(engine.B).toBeUndefined();
    // The inactive-state commit bumped (notifying the destroying listener) but
    // never dispatched the transition event onto a destroyed grid.
    expect(events).toHaveLength(1);
  });

  it('suppresses dispatch when the scroll callback destroys the grid mid-activation', () => {
    const { engine, events, scrollToRow } = harness();
    engine.j({ searchValue: 'alpha' });
    engine.b(model([{ id: '1', a: 'alpha' }, { id: '2', a: 'alpha' }]));
    const baseline = events.length;
    scrollToRow.mockImplementation(() => engine.D());
    expect(() => engine.goTo(1)).not.toThrow();
    expect(scrollToRow).toHaveBeenCalledOnce();
    // The post-scroll guard stops the findChanged from leaving a dead grid.
    expect(events).toHaveLength(baseline);
    expect(engine.B).toBeUndefined();
  });

  it('treats clearActive on a destroyed engine as a no-op', () => {
    const { engine, events } = harness();
    engine.j({ searchValue: 'alpha' });
    engine.b(model([{ id: '1', a: 'alpha' }]));
    engine.D();
    engine.v();
    expect(engine.B).toBeUndefined();
    expect(events).toHaveLength(1);
  });

  it('clearActive with an armed match clears it and dispatches once', () => {
    const { engine, events } = harness();
    engine.j({ searchValue: 'alpha' });
    engine.b(model([{ id: '1', a: 'alpha' }]));
    engine.goTo(1);
    expect(engine.B?.numOverall).toBe(1);
    const before = events.length;
    engine.v();
    expect(engine.B).toBeUndefined();
    expect(events).toHaveLength(before + 1);
  });
});

describe('FindEngine destruction while user callbacks run', () => {
  it('never resurrects engine state when getFindText destroys the grid during counting', () => {
    const { engine, events } = harness();
    engine.j({ searchValue: 'alpha' });
    const first: Row = { id: '1', a: 'alpha' };
    const rows: Row[] = [first, { id: '2', a: 'alpha' }];
    const destroyingModel = model(rows, {
      columns: [{
        colId: 'a',
        getText: (row: Row) => {
          engine.D();
          return row.a ?? '';
        },
      }],
    });
    expect(() => engine.b(destroyingModel)).not.toThrow();
    // The commit phase after the user callback must not write row references,
    // totals, active flag or the search value back onto a destroyed engine.
    expect(engine.A).toBe(false);
    expect(engine.T).toBe(0);
    expect(engine.F).toBeUndefined();
    expect(engine.B).toBeUndefined();
    expect(engine.g({
      node: { data: first, rowIndex: 0, rowPinned: null },
      column: { colId: 'a' },
    })).toBe(0);
    expect(events).toHaveLength(0);
  });

  it('treats prepare() on a destroyed engine as a no-op', () => {
    const { engine } = harness();
    engine.j({ searchValue: 'alpha' });
    engine.b(model([{ id: '1', a: 'alpha' }]));
    const versionBefore = engine.V();
    engine.D();
    expect(() => engine.r(null, { findSearchValue: 'beta' }, {
      s: true,
      o: false,
    })).not.toThrow();
    expect(engine.V()).toBe(versionBefore);
    expect(engine.F).toBeUndefined();
  });

  it('suppresses the inactive dispatch when a bump listener destroys during a synchronous bindModel', () => {
    const { engine, events } = harness();
    engine.j({});
    engine.U(() => engine.D());
    engine.b(model([{ id: '1', a: 'alpha' }]));
    expect(engine.A).toBe(false);
    expect(engine.T).toBe(0);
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
        if (armed) engine.D();
        return { caseSensitive: false };
      },
    });
    engine.j({ searchValue: 'alpha', findOptions: makeEvilOptions() });
    const row: Row = { id: '1', a: 'alpha' };
    engine.b(model([row]));
    expect(engine.T).toBe(1);
    // A fresh options reference bypasses the jsonEquals identity short-circuit,
    // so the toJSON hook fires inside refresh() after the entry guard but
    // before the commit-phase writes.
    engine.j({ searchValue: 'alpha', findOptions: makeEvilOptions() });
    armed = true;
    expect(() => engine.x(true)).not.toThrow();
    expect(engine.A).toBe(false);
    expect(engine.T).toBe(0);
    expect(engine.F).toBeUndefined();
    expect(engine.B).toBeUndefined();
    expect(engine.g({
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
    engine.j({ searchValue: 'alpha' });
    engine.b(model([{ id: '1', a: 'Alpha' }]));
    const cell = {
      node: { data: { id: '1', a: 'Alpha' }, rowIndex: 0, rowPinned: null },
      column: { colId: 'a' },
      value: 'Alpha',
    };
    expect(engine.P(cell).some((part) => part.match)).toBe(true);
    const throwingSensitiveOptions = {
      caseSensitive: true,
      toJSON() {
        throw new Error('json boom');
      },
    };
    engine.j({ searchValue: 'alpha', findOptions: throwingSensitiveOptions });
    expect(() => engine.x(true)).toThrow('json boom');
    // A pre-commit throw must not leave the sensitive caseFormat or any other
    // field half-installed: parts still resolve against the last good commit.
    expect(engine.P(cell).some((part) => part.match)).toBe(true);
    expect(engine.F).toBe('alpha');
    expect(engine.A).toBe(true);
    expect(engine.T).toBe(1);
    expect(engine.B).toBeUndefined();
  });
});

describe('FindEngine pinned navigation routing', () => {
  it('activates bottom-pinned matches through the bottom row index without scrolling', () => {
    const { engine, scrollToRow } = harness();
    const pinned: Row[] = [{ id: 'b1', a: 'alpha' }];
    engine.j({ searchValue: 'alpha' });
    engine.b(model([], { pinnedBottom: pinned }));
    engine.next();
    expect(engine.B?.node).toEqual({ data: pinned[0], rowIndex: 0, rowPinned: 'bottom' });
    expect(engine.B?.numOverall).toBe(1);
    expect(scrollToRow).not.toHaveBeenCalled();
  });
});

describe('FindEngine active match with a vanished anchor', () => {
  it('clears the preserved active match when its row disappears on rebind', () => {
    const { engine } = harness();
    const rows: Row[] = [{ id: '1', a: 'alpha' }, { id: '2', a: 'alpha' }];
    engine.j({ searchValue: 'alpha' });
    engine.b(model(rows));
    engine.goTo(2);
    expect(engine.B?.node.data).toBe(rows[1]);
    // A later model no longer contains the anchored row: resetActiveMatch
    // exhausts the container walk and returns undefined instead of pinning
    // the event to a ghost node.
    engine.b(model([{ id: '1', a: 'alpha' }]));
    expect(engine.T).toBe(1);
    expect(engine.B).toBeUndefined();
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
          engine.u(null, { findSearchValue: 'beta' }, { s: true, o: false });
        }
        return { caseSensitive: false };
      },
    });
    engine.j({ searchValue: 'alpha', findOptions: makeOptions() });
    engine.b(model([{ id: '1', a: 'alpha' }, { id: '2', a: 'beta beta' }]));
    expect(engine.T).toBe(1);
    const eventsBefore = events.length;
    // Fresh reference so the identity short-circuit cannot skip the stringify
    // window where the reentrant commit fires.
    engine.j({ searchValue: 'alpha', findOptions: makeOptions() });
    armed = true;
    engine.x(true);
    // The nested 'beta' commit is the latest write: the outer refresh counted
    // against 'alpha' and must abandon its stale containers instead of
    // overwriting the committed 'beta' state.
    expect(engine.F).toBe('beta');
    expect(engine.T).toBe(2);
    expect(events).toHaveLength(eventsBefore + 1);
    expect(events[events.length - 1]?.findSearchValue).toBe('beta');
  });

  it('keeps the reentrant commit made from a getFindText callback as the final state', () => {
    const { engine } = harness();
    let armed = false;
    engine.j({ searchValue: 'alpha' });
    const rows: Row[] = [{ id: '1', a: 'alpha' }, { id: '2', a: 'beta beta' }];
    engine.b(model(rows, {
      columns: [{
        colId: 'a',
        getText: (row: Row) => {
          if (armed) {
            armed = false;
            engine.u(null, { findSearchValue: 'beta' }, { s: true, o: false });
          }
          return row.a ?? '';
        },
      }],
    }));
    expect(engine.T).toBe(1);
    armed = true;
    engine.x(true);
    expect(engine.F).toBe('beta');
    expect(engine.T).toBe(2);
  });

  it('rolls modelState back when a bindModel refresh throws and self-heals on same-model retry', () => {
    const { engine } = harness();
    let throwNow = false;
    engine.j({ searchValue: 'alpha' });
    const first: Row = { id: '1', a: 'alpha' };
    engine.b(model([first]));
    expect(engine.T).toBe(1);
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
    expect(() => engine.b(nextModel)).toThrow('bind boom');
    // The failed swap must restore the previous model while the containers
    // stay on the last good commit.
    expect(engine.R(first)).not.toBeNull();
    expect(engine.R(second)).toBeNull();
    expect(engine.T).toBe(1);
    // A same-reference retry now rebinds for real instead of being swallowed
    // by the identity short-circuit on the torn modelState.
    throwNow = false;
    engine.b(nextModel);
    expect(engine.R(second)).not.toBeNull();
    expect(engine.T).toBe(2);
  });

  it('refreshes same-reference cyclic findOptions without a stringify throw', () => {
    const { engine } = harness();
    const cyclic: CompatFindOptions & { self?: unknown } = { caseSensitive: false };
    cyclic.self = cyclic;
    engine.j({ searchValue: 'alpha', findOptions: cyclic });
    engine.b(model([{ id: '1', a: 'alpha' }]));
    expect(() => engine.x(true)).not.toThrow();
    expect(engine.T).toBe(1);
    expect(engine.F).toBe('alpha');
  });
});
