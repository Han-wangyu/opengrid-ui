import { describe, expect, it, vi } from 'vitest';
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
    events.push({ type, ...props });
    return true;
  });
  const find = new FindController<Row>({
    options,
    api,
    emit: emitEvent,
    // Test shim for the deferred option channel: invoke the grid-option
    // callback inline so controller-level notification mechanics stay
    // testable without the bus timer (bus timing has its own suite).
    o: (_type, props) => {
      const callback = (options as { onFindChanged?: (event: unknown) => void }).onFindChanged;
      if (typeof callback === 'function') callback(props);
    },
    scroll: vi.fn(),
  });
  return { find, events, emitEvent };
}

describe('FindController reentrant commits from inside engine callbacks', () => {
  it('keeps the outer commit settled when a getFindText reentry flushes early and onFindChanged throws', () => {
    let reenter = false;
    let throwOnEvent = false;
    const oldRows: Row[] = [{ id: '1', a: 'alpha' }];
    const newRows: Row[] = [{ id: 'x', a: 'none' }, { id: '2', a: 'alpha' }];
    const { find, events } = makeController({
      rowData: oldRows,
      columnDefs: [{
        field: 'a',
        getFindText: ({ value }) => {
          // A benign option write reenters the controller while the outer
          // commit is still counting: its flush must not disarm the hold.
          if (reenter) find.S('rowHeight', 40);
          return String(value);
        },
      }],
      findSearchValue: 'alpha',
      onFindChanged: () => {
        if (throwOnEvent) throw new Error('onFindChanged boom');
      },
    });
    reenter = true;
    throwOnEvent = true;
    const eventsBefore = events.length;
    expect(() => find.u({ rowData: newRows, findSearchValue: 'alph' }))
      .toThrow('onFindChanged boom');
    // No cross-layer tear: option snapshot, engine inputs and counted matches
    // all stay on the new commit even though notification failed.
    expect(find.G('rowData')).toBe(newRows);
    expect(find.G('findSearchValue')).toBe('alph');
    expect(find.E.F).toBe('alph');
    expect(find.E.T).toBe(1);
    expect(events).toHaveLength(eventsBefore + 1);
    // The active match resolves to its real rowIndex in the committed model.
    throwOnEvent = false;
    find.E.next();
    expect(find.E.B?.node.data).toBe(newRows[1]);
    expect(find.E.B?.node.rowIndex).toBe(1);
    // A later healthy commit still flows through both notification channels.
    throwOnEvent = false;
    find.S('findSearchValue', 'alpha');
    expect(find.E.F).toBe('alpha');
    expect(events.length).toBeGreaterThan(eventsBefore + 1);
  });

  it('emits exactly one findChanged for a subscriber reentry that overwrites the search value', () => {
    const { find, events } = makeController({
      rowData: [{ id: '1', a: 'alpha' }, { id: '2', a: 'beta' }],
      columnDefs: [{ field: 'a' }],
    });
    let reentered = false;
    const ticks: number[] = [];
    const base = find.V();
    const unsubscribe = find.U(() => {
      ticks.push(find.E.V());
      if (reentered) return;
      reentered = true;
      find.S('findSearchValue', 'beta');
    });
    find.S('findSearchValue', 'alpha');
    unsubscribe();
    // Both commits bump the version (two subscriber ticks after the
    // construction-time seed), but the outer emit must not be duplicated on
    // the inner commit's overwritten state.
    expect(ticks).toEqual([base + 1, base + 2]);
    expect(find.E.F).toBe('beta');
    const findChanged = events.filter((event) => event.type === 'findChanged');
    expect(findChanged).toHaveLength(1);
    expect(findChanged[0]?.findSearchValue).toBe('beta');
  });

  it('delivers a reentrant commit from a findChanged event listener instead of stranding it', () => {
    const { find, events, emitEvent } = makeController({
      rowData: [{ id: '1', a: 'alpha' }, { id: '2', a: 'beta' }],
      columnDefs: [{ field: 'a' }],
    });
    emitEvent.mockImplementation((type: string, props: Record<string, unknown>) => {
      events.push({ type, ...props });
      // An api-level addEventListener('findChanged') listener writes another
      // search value while the outer flush is still emitting.
      if (props.findSearchValue === 'alpha') find.S('findSearchValue', 'beta');
      return true;
    });
    find.S('findSearchValue', 'alpha');
    const findChanged = events.filter((event) => event.type === 'findChanged');
    expect(findChanged.map((event) => event.findSearchValue)).toEqual(['alpha', 'beta']);
    expect(find.E.F).toBe('beta');
    // The reentrant commit must not leave a parked notification that a later
    // unrelated option write flushes out as a ghost event.
    const eventsBefore = events.length;
    find.S('rowHeight', 40);
    expect(events).toHaveLength(eventsBefore);
    expect(find.E.V()).toBe(find.V());
  });

  it('delivers a reentrant commit made from inside onFindChanged without losing the version bump', () => {
    const { find, events } = makeController({
      rowData: [{ id: '1', a: 'alpha' }, { id: '2', a: 'beta' }],
      columnDefs: [{ field: 'a' }],
      onFindChanged: (event) => {
        if (event.findSearchValue === 'alpha') find.S('findSearchValue', 'beta');
      },
    });
    const base = find.V();
    find.S('findSearchValue', 'alpha');
    const findChanged = events.filter((event) => event.type === 'findChanged');
    expect(findChanged.map((event) => event.findSearchValue)).toEqual(['alpha', 'beta']);
    // Both commits advanced the version, so CompatGrid re-renders the final
    // highlight instead of being stuck on the first search value.
    expect(find.V()).toBe(base + 2);
    expect(find.E.F).toBe('beta');
    const eventsBefore = events.length;
    find.S('rowHeight', 42);
    expect(events).toHaveLength(eventsBefore);
  });

  it('delivers three nested reentrant commits to later channels in LIFO order', () => {
    const delivery: string[] = [];
    const { find, emitEvent } = makeController({
      rowData: [{ id: '1', a: 'alpha' }, { id: '2', a: 'beta' }, { id: '3', a: 'gamma' }],
      columnDefs: [{ field: 'a' }],
      onFindChanged: (event) => delivery.push(`onFindChanged:${String(event.findSearchValue)}`),
    });
    emitEvent.mockImplementation((type: string, props: Record<string, unknown>) => {
      const value = String(props.findSearchValue);
      delivery.push(`event:${value}`);
      if (value === 'alpha') find.S('findSearchValue', 'beta');
      else if (value === 'beta') find.u({ findSearchValue: 'gamma' });
      return true;
    });
    find.S('findSearchValue', 'alpha');
    // The event-listener channel walks alpha -> beta -> gamma while the outer
    // emit is still on the stack; the onFindChanged channel, invoked after the
    // listener per dispatch, therefore observes the nested values first.
    expect(delivery).toEqual([
      'event:alpha',
      'event:beta',
      'event:gamma',
      'onFindChanged:gamma',
      'onFindChanged:beta',
      'onFindChanged:alpha',
    ]);
    expect(find.E.F).toBe('gamma');
    const delivered = delivery.length;
    find.S('rowHeight', 40);
    expect(delivery).toHaveLength(delivered);
  });
});
