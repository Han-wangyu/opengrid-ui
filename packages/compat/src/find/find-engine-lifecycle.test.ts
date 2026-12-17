import { describe, expect, it, vi } from 'vitest';
import { FindEngine } from './find-engine';
import type {
  CompatFindChangedEvent,
  CompatFindNode,
  CompatFindOptions,
  FindModel,
} from './find-types';
import type { CompatRow } from '../types';

interface Row extends CompatRow {
  id: string;
  a?: string;
  b?: string;
}

function fieldColumn(colId: 'a' | 'b') {
  return { colId, getText: (row: Row) => row[colId] };
}

function model(rows: Row[], extra: Partial<FindModel<Row>> = {}): FindModel<Row> {
  return {
    columns: [fieldColumn('a'), fieldColumn('b')],
    center: rows,
    pinnedTop: [],
    pinnedBottom: [],
    ...extra,
  };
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

function setSearch(engine: FindEngine, value: string): void {
  engine.commit(null, { findSearchValue: value }, { search: true, options: false });
}

function setFindOptions(engine: FindEngine, findOptions: CompatFindOptions): void {
  engine.commit(null, { findOptions }, { search: false, options: true });
}

describe('FindEngine commit reaction coalescing', () => {
  it('skips refresh entirely when equal findOptions are re-applied', () => {
    const { engine, events } = harness();
    engine.configure({ searchValue: 'a', findOptions: { caseSensitive: false } });
    engine.bindModel(model([{ id: '1', a: 'Alpha' }]));
    const eventsAfterBind = events.length;
    const versionAfterBind = engine.getVersion();
    // Upstream fired.options with a _jsonEquals-equal payload fires no reaction.
    setFindOptions(engine, { caseSensitive: false });
    expect(events).toHaveLength(eventsAfterBind);
    expect(engine.getVersion()).toBe(versionAfterBind);
  });

  it('refreshes and wipes the active match when findOptions actually differ', () => {
    const { engine } = harness();
    engine.configure({ searchValue: 'alpha', findOptions: { caseSensitive: true } });
    engine.bindModel(model([{ id: '1', a: 'Alpha' }, { id: '2', a: 'alpha' }]));
    expect(engine.totalMatches).toBe(1);
    engine.goTo(1);
    expect(engine.activeMatch).toBeDefined();
    setFindOptions(engine, {});
    expect(engine.totalMatches).toBe(2);
    expect(engine.activeMatch).toBeUndefined();
  });

  it('does nothing when neither change flag is set, even with a new payload', () => {
    const { engine, events } = harness();
    engine.configure({ searchValue: 'a' });
    engine.bindModel(model([{ id: '1', a: 'Alpha' }]));
    const baseline = events.length;
    engine.commit(
      null,
      { findSearchValue: 'different' },
      { search: false, options: false },
    );
    expect(events).toHaveLength(baseline);
    expect(engine.searchValue).toBe('a');
  });

  it('runs a replacement model and fired search in one refresh with one event', () => {
    const { engine, events } = harness();
    engine.configure({});
    engine.bindModel(model([{ id: '1', a: 'alpha' }]));
    const baseline = events.length;
    const next = model([{ id: '1', a: 'alpha' }, { id: '2', a: 'alpha' }]);
    engine.commit(
      next,
      { findSearchValue: 'alpha' },
      { search: true, options: false },
    );
    expect(events).toHaveLength(baseline + 1);
    expect(engine.totalMatches).toBe(2);
    // A fired search wipes the active match even when a model came with it.
    expect(engine.activeMatch).toBeUndefined();
  });

  it('keeps the active match when only a replacement model is committed', () => {
    const { engine, events } = harness();
    const rows: Row[] = [{ id: '1', a: 'match' }, { id: '2', a: 'match' }];
    engine.configure({ searchValue: 'match' });
    engine.bindModel(model(rows));
    engine.goTo(2);
    const baseline = events.length;
    engine.commit(model([...rows]), {}, { search: false, options: false });
    expect(events).toHaveLength(baseline + 1);
    expect(engine.activeMatch?.numOverall).toBe(2);
  });
});

describe('FindEngine refresh dispatch and scroll contract', () => {
  it('dispatches one findChanged and never scrolls when refresh preserves the active match', () => {
    const { engine, events, scrollToRow } = harness();
    engine.configure({ searchValue: 'match' });
    const rows: Row[] = [{ id: '1', a: 'match' }, { id: '2', a: 'match' }];
    engine.bindModel(model(rows));
    engine.goTo(2);
    expect(scrollToRow).toHaveBeenCalledTimes(1);
    const eventsBeforeRebind = events.length;
    // Same-shape model with the same row objects keeps the active match via
    // resetActiveMatch: direct assignment, no setActive, no scroll, one event.
    engine.bindModel(model([...rows]));
    expect(engine.activeMatch?.numOverall).toBe(2);
    expect(events).toHaveLength(eventsBeforeRebind + 1);
    expect(scrollToRow).toHaveBeenCalledTimes(1);
  });
});

describe('FindEngine goTo input contract', () => {
  it.each([0, -1, 1.5, Number.NaN])('ignores illegal match number %s', (illegal) => {
    const { engine } = harness();
    engine.configure({ searchValue: 'a' });
    engine.bindModel(model([{ id: '1', a: 'alpha' }]));
    engine.goTo(illegal);
    expect(engine.activeMatch).toBeUndefined();
  });

  it('stays silent when the match number exceeds totalMatches', () => {
    const { engine } = harness();
    engine.configure({ searchValue: 'a' });
    engine.bindModel(model([{ id: '1', a: 'alpha' }]));
    engine.goTo(99);
    expect(engine.activeMatch).toBeUndefined();
    engine.goTo(1);
    expect(engine.activeMatch?.numOverall).toBe(1);
  });
});

describe('FindEngine destroy', () => {
  it('becomes a silent no-op after destroy and drops retained state', () => {
    const { engine, events, scrollToRow } = harness();
    const rows: Row[] = [{ id: '1', a: 'Alpha' }];
    engine.configure({ searchValue: 'alpha' });
    engine.bindModel(model(rows));
    const listener = vi.fn();
    engine.subscribe(listener);
    engine.destroy();
    expect(engine.isActive).toBe(false);
    expect(engine.totalMatches).toBe(0);
    expect(engine.activeMatch).toBeUndefined();
    expect(engine.resolveNode(rows[0] as Row)).toBeNull();
    setSearch(engine, 'alpha');
    engine.next();
    engine.previous();
    engine.goTo(1);
    engine.refresh(true);
    engine.bindModel(model(rows));
    expect(events).toHaveLength(1);
    expect(listener).not.toHaveBeenCalled();
    expect(scrollToRow).not.toHaveBeenCalled();
    // Subscriptions taken post-destroy hand back an inert unsubscribe:
    // invoking it (twice, since callers may run cleanup repeatedly) is a
    // no-op rather than a throw.
    const unsubscribe = engine.subscribe(listener);
    expect(() => {
      unsubscribe();
      unsubscribe();
    }).not.toThrow();
  });
});

describe('FindEngine commit and destroy hardening', () => {
  it('treats an equal-options commit with a new model as one maintain-active refresh', () => {
    const { engine, events } = harness();
    engine.configure({ searchValue: 'match', findOptions: { caseSensitive: false } });
    const rows: Row[] = [{ id: '1', a: 'match' }, { id: '2', a: 'match' }];
    engine.bindModel(model(rows));
    engine.goTo(2);
    const baseline = events.length;
    engine.commit(
      model([...rows]),
      { findOptions: { caseSensitive: false } },
      { search: false, options: true },
    );
    expect(events).toHaveLength(baseline + 1);
    expect(engine.activeMatch?.numOverall).toBe(2);
  });

  it('skips refresh when a committed model is shape-identical', () => {
    const { engine, events } = harness();
    engine.configure({ searchValue: 'a' });
    const rows: Row[] = [{ id: '1', a: 'alpha' }];
    const bound = model(rows);
    engine.bindModel(bound);
    const baseline = events.length;
    const version = engine.getVersion();
    engine.commit(bound, {}, { search: false, options: false });
    expect(events).toHaveLength(baseline);
    expect(engine.getVersion()).toBe(version);
  });

  it('does not dispatch when a bump listener destroys the engine', () => {
    const { engine, events } = harness();
    engine.subscribe(() => engine.destroy());
    engine.configure({ searchValue: 'a' });
    engine.bindModel(model([{ id: '1', a: 'alpha' }]));
    // The bind refresh bumps into the destroying listener; the post-bump guard
    // stops the findChanged dispatch from leaving the dead engine.
    expect(events).toHaveLength(0);
    expect(engine.isActive).toBe(false);
  });

  it('makes destroy idempotent and clearActive a silent no-op without a match', () => {
    const { engine, events } = harness();
    engine.configure({ searchValue: 'a' });
    engine.bindModel(model([{ id: '1', a: 'alpha' }]));
    engine.clearActive();
    expect(engine.activeMatch).toBeUndefined();
    const baseline = events.length;
    engine.clearActive();
    expect(events).toHaveLength(baseline);
    expect(() => {
      engine.destroy();
      engine.destroy();
    }).not.toThrow();
  });

  it('answers cell queries for null values and cells without an active match', () => {
    const { engine } = harness();
    engine.configure({ searchValue: 'a' });
    const row: Row = { id: '1', a: 'alpha' };
    engine.bindModel(model([row]));
    const node: CompatFindNode<Row> = { data: row, rowIndex: 0, rowPinned: null };
    // An empty cell under an active search yields no parts at all; the
    // single-empty-part contract only applies while the search is inactive.
    expect(engine.getParts({ value: '', node, column: { colId: 'a' } })).toEqual([]);
    // No active match after a clear: every part reports inactive.
    engine.clearActive();
    const parts = engine.getParts({ value: 'alpha', node, column: { colId: 'b' } });
    expect(parts.every((part) => !part.activeMatch)).toBe(true);
  });
});

describe('FindEngine forced model rebind and atomic refresh', () => {
  it('rebinds a shape-identical model when the forced model flag is set, picking up in-place mutations', () => {
    const { engine } = harness();
    engine.configure({ searchValue: 'alpha' });
    const rows: Row[] = [{ id: '1', a: 'alpha' }];
    const bound = model(rows);
    engine.bindModel(bound);
    expect(engine.totalMatches).toBe(1);
    // Same array reference, mutated in place: isSameFindModel would short
    // circuit, but API-origin object writes force-fire like v37 gos.
    rows.push({ id: '2', a: 'alpha' });
    engine.commit(bound, {}, { search: false, options: false, model: true });
    expect(engine.totalMatches).toBe(2);
    // The React bind path keeps the identity short circuit on the same model.
    const version = engine.getVersion();
    engine.bindModel(bound);
    expect(engine.getVersion()).toBe(version);
  });

  it('keeps committed match state when a user callback throws during counting', () => {
    const { engine, events } = harness();
    engine.configure({ searchValue: 'alpha' });
    const rows: Row[] = [{ id: '1', a: 'alpha' }, { id: '2', a: 'alpha' }];
    engine.bindModel(model(rows));
    engine.goTo(2);
    const eventsBefore = events.length;
    const throwing: FindModel<Row> = {
      columns: [{ colId: 'a', getText: () => { throw new Error('boom'); } }],
      center: rows,
      pinnedTop: [],
      pinnedBottom: [],
    };
    expect(() => engine.commit(
      throwing,
      {},
      { search: false, options: false, model: true },
    )).toThrow('boom');
    // Match containers, totals, active match and search scalar all survive.
    expect(engine.totalMatches).toBe(2);
    expect(engine.activeMatch?.numOverall).toBe(2);
    expect(engine.searchValue).toBe('alpha');
    expect(engine.isActive).toBe(true);
    expect(events).toHaveLength(eventsBefore);
    // A healthy retry of the same write recomputes normally.
    engine.commit(model(rows), {}, {
      search: false,
      options: false,
      model: true,
    });
    expect(engine.totalMatches).toBe(2);
  });

  it('leaves state intact when a non-string search value throws, then accepts a retry', () => {
    const { engine } = harness();
    engine.configure({ searchValue: 'alpha' });
    engine.bindModel(model([{ id: '1', a: 'alpha' }]));
    expect(() => engine.commit(
      null,
      { findSearchValue: 123 as unknown as string },
      { search: true, options: false },
    )).toThrow(TypeError);
    expect(engine.searchValue).toBe('alpha');
    expect(engine.totalMatches).toBe(1);
    expect(engine.isActive).toBe(true);
    setSearch(engine, 'beta');
    expect(engine.searchValue).toBe('beta');
    expect(engine.totalMatches).toBe(0);
  });
});
