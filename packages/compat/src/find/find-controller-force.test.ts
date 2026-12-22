import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emittedDiagnostics, resetDiagnostics } from '../diagnostics';
import type { CompatGridApi, CompatGridOptions } from '../types';
import type { CompatRow } from '../row';
import { FindController } from './find-controller';

interface Row extends CompatRow {
  id: string;
  a?: string;
}

const api = { gridId: 'api' } as unknown as CompatGridApi;

function makeController(options: CompatGridOptions<Row>) {
  const events: Array<Record<string, unknown>> = [];
  const emitEvent = vi.fn((type: string, props: Record<string, unknown>) => {
    events.push({ type, ...props }); return true;
  });
  const find = new FindController<Row>({
    options,
    api,
    emit: emitEvent,
    // Test shim mirroring the production bus seam at flush time.
    o: (_t, props) => (options as { onFindChanged?: (event: unknown) => void }).onFindChanged?.(props),
    scroll: vi.fn(),
  });
  return { find, events, emitEvent };
}

describe('FindController forced model rebind (v37 api object force-fire)', () => {
  it('rebinds when the same rowData reference is mutated and re-applied', () => {
    const rows: Row[] = [{ id: '1', a: 'alpha' }];
    const { find } = makeController({
      rowData: rows,
      columnDefs: [{ field: 'a' }],
      findSearchValue: 'alpha',
    });
    expect(find.E.T).toBe(1);
    rows.push({ id: '2', a: 'alpha' });
    // Same array identity: without the force flag isSameFindModel would skip
    // the rebind and the pushed row would stay invisible to find.
    find.S('rowData', rows);
    expect(find.E.T).toBe(2);
    expect(find.G('rowData')).toBe(rows);
  });

  it('rebinds mutated same-reference pinned arrays through updateGridOptions', () => {
    const pinned: Row[] = [];
    const { find } = makeController({
      rowData: [{ id: '1', a: 'alpha' }],
      pinnedTopRowData: pinned,
      columnDefs: [{ field: 'a' }],
      findSearchValue: 'alpha',
    });
    expect(find.E.T).toBe(1);
    pinned.push({ id: 'p1', a: 'alpha' });
    find.u({ pinnedTopRowData: pinned });
    expect(find.E.T).toBe(2);
  });
});

describe('FindController live context accessor', () => {
  it('resolves context from the current snapshot inside getFindText without a model rebuild', () => {
    const seenContexts: unknown[] = [];
    const { find } = makeController({
      rowData: [{ id: '1', a: 'alpha' }],
      columnDefs: [{
        field: 'a',
        getFindText: ({ context }) => {
          seenContexts.push(context);
          return 'alpha';
        },
      }],
      context: { tenant: 'v1' },
      findSearchValue: 'alpha',
    });
    expect(seenContexts.at(-1)).toEqual({ tenant: 'v1' });
    find.S('context', { tenant: 'v2' });
    // A new search forces a recount; the callback must read v2 even though no
    // columnDefs/rowData reaction (and thus no model rebuild) fired.
    find.S('findSearchValue', 'alph');
    expect(seenContexts.at(-1)).toEqual({ tenant: 'v2' });
  });
});

describe('FindController commit rollback', () => {
  beforeEach(() => resetDiagnostics());
  it('retains the raw search write and preserves engine state when getFindText throws', () => {
    const { find, events } = makeController({
      rowData: [{ id: '1', a: 'alpha' }],
      columnDefs: [{ field: 'a' }],
      findSearchValue: 'alpha',
    });
    const baselineEvents = events.length;
    expect(find.E.T).toBe(1);
    expect(find.G('findSearchValue')).toBe('alpha');
    // Go inactive first so the throwing model can be installed without a count.
    find.S('findSearchValue', null);
    find.S('columnDefs', [{
      field: 'a',
      getFindText: () => { throw new Error('find text boom'); },
    }]);
    expect(find.E.A).toBe(false);
    expect(() => find.S('findSearchValue', 'alph')).toThrow('find text boom');
    // Counting starts after the raw option commit, so its throw retains that
    // write even though the engine keeps the last successfully counted value.
    expect(find.G('findSearchValue')).toBe('alph');
    expect(find.E.F).toBeUndefined();
    expect(find.E.A).toBe(false);
    expect(events).toHaveLength(baselineEvents + 1);
    // A changed raw value starts a new reaction once the callback is repaired.
    find.u({
      columnDefs: [{ field: 'a' }],
      findSearchValue: 'alpha',
    });
    expect(find.E.F).toBe('alpha');
    expect(find.E.T).toBe(1);
    expect(find.G('findSearchValue')).toBe('alpha');
  });

  it('rethrows the error after the raw search commit without poisoning later writes', () => {
    const { find } = makeController({
      rowData: [{ id: '1', a: 'alpha' }],
      columnDefs: [{
        field: 'a',
        getFindText: () => { throw new Error('fatal'); },
      }],
    });
    expect(() => find.S('findSearchValue', 'alpha')).toThrow('fatal');
    expect(find.G('findSearchValue')).toBe('alpha');
    // A later healthy write still works: the failed counting phase left no
    // poisoned engine state, and a changed raw value starts a new reaction.
    find.S('columnDefs', [{ field: 'a' }]);
    find.S('findSearchValue', 'alph');
    expect(find.E.T).toBe(1);
  });
});

describe('FindController malformed container and throwing callback rollback', () => {
  it('rolls a non-array pinnedTopRowData write back and keeps the engine usable', () => {
    const { find, events } = makeController({
      rowData: [{ id: '1', a: 'alpha' }, { id: '2', a: 'alpha' }],
      columnDefs: [{ field: 'a' }],
      findSearchValue: 'alpha',
    });
    const eventsBefore = events.length;
    expect(() => find.S('pinnedTopRowData', {})).toThrow(TypeError);
    expect(find.G('pinnedTopRowData')).toBeUndefined();
    expect(events).toHaveLength(eventsBefore);
    // The failed swap must leave the engine on its last good commit: refresh,
    // reads and a later healthy write all keep working instead of paralyzing it.
    expect(() => find.E.x(true)).not.toThrow();
    expect(find.E.T).toBe(2);
    const boundRows = find.G('rowData') as Row[];
    expect(find.E.R(boundRows[0] as Row)).toEqual({
      data: boundRows[0],
      rowIndex: 0,
      rowPinned: null,
    });
    find.S('pinnedTopRowData', [{ id: 'p', a: 'alpha' }]);
    expect(find.E.T).toBe(3);
  });

  it('rolls a non-array rowData write back and keeps the engine usable', () => {
    const { find, events } = makeController({
      rowData: [{ id: '1', a: 'alpha' }],
      columnDefs: [{ field: 'a' }],
      findSearchValue: 'alpha',
    });
    const eventsBefore = events.length;
    expect(() => find.S('rowData', {})).toThrow(TypeError);
    expect(find.G('rowData')).toEqual([{ id: '1', a: 'alpha' }]);
    // A failed pre-commit swap dispatches nothing beyond the last good commit.
    expect(events).toHaveLength(eventsBefore);
    expect(() => find.E.x(true)).not.toThrow();
    expect(find.E.T).toBe(1);
    find.S('rowData', [{ id: '2', a: 'alpha' }]);
    expect(find.E.T).toBe(1);
  });

  it('rolls a non-array pinnedBottomRowData write back from the last failure point', () => {
    const { find, events } = makeController({
      rowData: [{ id: '1', a: 'alpha' }, { id: '2', a: 'alpha' }],
      columnDefs: [{ field: 'a' }],
      findSearchValue: 'alpha',
    });
    const eventsBefore = events.length;
    // pinnedBottom is the last container built during install(): its throw
    // must still leave every committed field on the previous model.
    expect(() => find.S('pinnedBottomRowData', {})).toThrow(TypeError);
    expect(find.G('pinnedBottomRowData')).toBeUndefined();
    expect(events).toHaveLength(eventsBefore);
    expect(() => find.E.x(true)).not.toThrow();
    expect(find.E.T).toBe(2);
    const boundRows = find.G('rowData') as Row[];
    expect(find.E.R(boundRows[1] as Row)).toEqual({
      data: boundRows[1],
      rowIndex: 1,
      rowPinned: null,
    });
    find.S('pinnedBottomRowData', [{ id: 'b', a: 'alpha' }]);
    expect(find.E.T).toBe(3);
  });

  it('recovers from a throwing getFindText search write through the public api', () => {
    let boom = false;
    const { find } = makeController({
      rowData: [{ id: '1', a: 'alpha' }],
      columnDefs: [{
        field: 'a',
        getFindText: ({ value }) => {
          if (boom) throw new Error('boom');
          return String(value);
        },
      }],
      findSearchValue: 'alpha',
    });
    expect(find.E.T).toBe(1);
    boom = true;
    expect(() => find.S('findSearchValue', 'beta')).toThrow('boom');
    // The raw option remains 'beta'; only the engine pending value rolls back
    // to 'alpha', so an explicit refresh recomputes the last counted needle.
    expect(find.G('findSearchValue')).toBe('beta');
    boom = false;
    find.E.x(true);
    expect(find.E.F).toBe('alpha');
    expect(find.E.T).toBe(1);
    find.S('findSearchValue', 'alpha');
    find.S('findSearchValue', 'beta');
    expect(find.E.F).toBe('beta');
    expect(find.E.T).toBe(0);
  });
});

describe('FindController scroll teardown guard', () => {
  it('emits nothing further when scrollToRow destroys the grid during activation', () => {
    const emitEvent = vi.fn();
    const onFindChanged = vi.fn();
    let find: FindController<Row>;
    find = new FindController<Row>({
      options: {
        rowData: [{ id: '1', a: 'alpha' }, { id: '2', a: 'alpha' }],
        columnDefs: [{ field: 'a' }],
        findSearchValue: 'alpha',
        onFindChanged,
      },
      api,
      emit: emitEvent,
      scroll: () => find.D(),
    });
    const emitsBeforeActivation = emitEvent.mock.calls.length;
    const callbacksBeforeActivation = onFindChanged.mock.calls.length;
    expect(() => find.E.goTo(1)).not.toThrow();
    // The destroy inside the scroll callback leaves no dispatch after scroll:
    // neither the grid emitter nor onFindChanged resurrect the dead grid.
    expect(emitEvent).toHaveBeenCalledTimes(emitsBeforeActivation);
    expect(onFindChanged).toHaveBeenCalledTimes(callbacksBeforeActivation);
    expect(find.E.A).toBe(false);
  });
});

describe('FindController post-commit notification error isolation', () => {
  it('keeps the committed snapshot and engine state when onFindChanged throws', () => {
    let throwOnEvent = false;
    const oldRows: Row[] = [{ id: '1', a: 'alpha' }];
    const newRows: Row[] = [{ id: 'x', a: 'none' }, { id: '2', a: 'alpha' }];
    const { find, events } = makeController({
      rowData: oldRows,
      columnDefs: [{ field: 'a' }],
      findSearchValue: 'alpha',
      onFindChanged: () => { if (throwOnEvent) throw new Error('onFindChanged boom'); },
    });
    const eventsBefore = events.length;
    throwOnEvent = true;
    expect(() => find.u({ rowData: newRows, findSearchValue: 'alph' }))
      .toThrow('onFindChanged boom');
    throwOnEvent = false;
    // The notification phase runs after the commit boundary: its failure must
    // not rewind the option snapshot, the bound model or the counted matches.
    expect(find.G('rowData')).toBe(newRows);
    expect(find.G('findSearchValue')).toBe('alph');
    expect(find.E.F).toBe('alph');
    expect(find.E.T).toBe(1);
    expect(events).toHaveLength(eventsBefore + 1);
    // The active row resolves to its real position in the committed model,
    // never to the ?? 0 fallback of a rolled-back model.
    find.E.next();
    expect(find.E.B?.node.data).toBe(newRows[1]);
    expect(find.E.B?.node.rowIndex).toBe(1);
    // A later healthy commit still dispatches through the same channels.
    find.S('findSearchValue', 'alpha');
    expect(find.E.F).toBe('alpha');
    expect(find.E.T).toBe(1);
    expect(events.length).toBeGreaterThan(eventsBefore + 1);
  });

  it('does not roll the commit back when an engine subscriber throws from the bump', () => {
    let throwOnNotify = false;
    const { find, events } = makeController({
      rowData: [{ id: '1', a: 'alpha' }],
      columnDefs: [{ field: 'a' }],
      findSearchValue: 'alpha',
    });
    const eventsBefore = events.length;
    const unsubscribe = find.U(() => { if (throwOnNotify) throw new Error('subscriber boom'); });
    throwOnNotify = true;
    expect(() => find.S('findSearchValue', 'alph')).toThrow('subscriber boom');
    throwOnNotify = false;
    // bump() threw before dispatch, but the committed option and engine state
    // stay coherent instead of being rewound to the previous commit.
    expect(find.G('findSearchValue')).toBe('alph');
    expect(find.E.F).toBe('alph');
    expect(find.E.T).toBe(1);
    expect(events).toHaveLength(eventsBefore);
    unsubscribe();
    find.S('findSearchValue', 'alpha');
    expect(find.E.F).toBe('alpha');
    expect(events).toHaveLength(eventsBefore + 1);
  });
});

describe('FindController inactive-option diagnostics and destroy idempotency', () => {
  beforeEach(() => resetDiagnostics());

  it('emits one dev diagnostic per inactive key from both option entry points', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { find } = makeController({ rowData: [] });
    find.S('animateRows', true);
    find.u({ headerHeight: 40, animateRows: false });
    expect(emittedDiagnostics()).toContain('animateRows');
    expect(emittedDiagnostics()).toContain('headerHeight');
    // Each key is reported at most once even across both entry points.
    expect(emittedDiagnostics().filter((name) => name === 'animateRows')).toHaveLength(1);
    warn.mockRestore();
  });

  it('makes destroy idempotent and keeps every later option call silent', () => {
    const { find, events } = makeController({ rowData: [] });
    const listener = vi.fn();
    const unsubscribe = find.U(listener);
    find.D();
    expect(() => find.D()).not.toThrow();
    find.S('findSearchValue', 'al');
    find.u({ rowHeight: 12 });
    expect(events).toHaveLength(0);
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });
});
