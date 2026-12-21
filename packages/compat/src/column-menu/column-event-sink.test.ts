import { describe, expect, it, vi } from 'vitest';
import type { CompatGridApi, CompatGridOptions } from '../types';
import { createColumnEventSink } from './column-event-sink';

function setup(liveOptions: Partial<CompatGridOptions> = {}) {
  const emit = vi.fn();
  const emitOption = vi.fn();
  const api = { getGridId: () => 'grid-1' } as CompatGridApi;
  const options = vi.fn(() => ({ context: { tenant: 't1' }, ...liveOptions }) as CompatGridOptions);
  const sink = createColumnEventSink({ api, options, emit, emitOption });
  return { emit, emitOption, api, options, sink };
}

describe('createColumnEventSink', () => {
  it('translates every neutral kind onto the host event vocabulary', () => {
    const { sink, emit } = setup();
    const cases: Array<[string, string]> = [
      ['visible', 'columnVisible'],
      ['pinned', 'columnPinned'],
      ['moved', 'columnMoved'],
      ['resized', 'columnResized'],
      ['sort', 'sortChanged'],
      ['everything', 'columnEverythingChanged'],
      ['reset', 'columnsReset'],
      ['menu-visible', 'columnMenuVisibleChanged'],
      ['header-context', 'columnHeaderContextMenu'],
    ];
    for (const [kind, type] of cases) {
      sink.emit(kind as never, {});
      const event = emit.mock.calls.at(-1)![1] as Record<string, unknown>;
      expect(event).toMatchObject({ type });
      expect(event).not.toHaveProperty('column');
      expect(event).not.toHaveProperty('columnId');
    }
  });

  it('fans every event out on both the api bus and the option channel', () => {
    const { sink, emit, emitOption } = setup();
    sink.emit('menu-visible', { visible: true, switchingTab: false, key: 'menu' });
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emitOption).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0]).toEqual(emitOption.mock.calls[0]);
  });

  it('translates neutral popup keys onto the host columnMenu/columnChooser vocabulary', () => {
    const { sink, emit } = setup();
    sink.emit('menu-visible', { visible: true, switchingTab: false, key: 'menu' });
    sink.emit('menu-visible', { visible: false, switchingTab: false, key: 'chooser' });
    expect(emit.mock.calls[0]![1]).toMatchObject({ key: 'columnMenu' });
    expect(emit.mock.calls[1]![1]).toMatchObject({ key: 'columnChooser' });
  });

  it('envelopes payloads with api and live context without mutating the input', () => {
    const { sink, emit, api } = setup();
    const payload = { id: 'a', visible: false };
    sink.emit('menu-visible', payload);
    expect(emit.mock.calls[0]![1]).toMatchObject({
      type: 'columnMenuVisibleChanged',
      api,
      context: { tenant: 't1' },
      columnId: 'a',
      visible: false,
    });
    expect(payload).not.toHaveProperty('columnId');
  });

  it('wraps object columns carrying getId into the v37 column contract', () => {
    const { sink, emit } = setup();
    const column = { getId: () => 'a', getDef: () => ({}), isVisible: () => true, getPin: () => null, getWidth: () => 80, getVisibleIndex: () => 0 };
    sink.emit('pinned', { pin: 'left', source: 'api', column, columns: [column] });
    const delivered = emit.mock.calls[0]![1] as {
      column: { colId: string; getColId(): string };
      columnId?: string;
    };
    expect(delivered.column.colId).toBe('a');
    expect(delivered.column.getColId()).toBe('a');
    expect(delivered).not.toHaveProperty('columnId');
  });

  it('batches visibility columns and uses the v37 chooser source vocabulary', () => {
    const { sink, emit } = setup();
    const column = (id: string) => ({
      getId: () => id,
      getDef: () => ({}),
      isVisible: () => false,
      getPin: () => null,
      getWidth: () => 80,
      getVisibleIndex: () => 0,
    });
    sink.emit('visible', {
      visible: false,
      source: 'chooser',
      column: null,
      columns: [column('score'), column('rank')],
    });
    const event = emit.mock.calls[0]![1] as Record<string, unknown>;
    expect(event).toMatchObject({ visible: false, source: 'columnMenu', column: null });
    expect(event).not.toHaveProperty('id');
    expect(event).not.toHaveProperty('columnId');
    expect((event.columns as Array<{ colId: string }>).map(c => c.colId)).toEqual(['score', 'rank']);
  });

  it('translates everything events and the chooser source without column fields', () => {
    const { sink, emit, emitOption } = setup();
    sink.emit('everything', { source: 'chooser' });
    expect(emit.mock.calls[0]![1]).toMatchObject({
      type: 'columnEverythingChanged', source: 'columnMenu',
    });
    expect(emit.mock.calls[0]![1]).not.toHaveProperty('columns');
    expect(emitOption).toHaveBeenCalledWith(
      'columnEverythingChanged', emit.mock.calls[0]![1],
    );
  });

  it('translates batched pin payloads to pinned and removes internal fields', () => {
    const { sink, emit } = setup();
    const column = (id: string) => ({
      getId: () => id,
      getDef: () => ({}),
      isVisible: () => true,
      getPin: () => 'right',
      getWidth: () => 80,
      getVisibleIndex: () => 0,
    });
    sink.emit('pinned', {
      pin: 'right', source: 'api', column: null, columns: [column('name'), column('city')],
    });
    const event = emit.mock.calls[0]![1] as Record<string, unknown>;
    expect(event).toMatchObject({ pinned: 'right', source: 'api', column: null });
    expect(event).not.toHaveProperty('pin');
    expect(event).not.toHaveProperty('id');
    expect((event.columns as Array<{ colId: string }>).map(c => c.colId)).toEqual(['name', 'city']);
  });

  it('batches resize columns and removes internal width bookkeeping fields', () => {
    const { sink, emit } = setup();
    const column = (id: string) => ({
      getId: () => id,
      getDef: () => ({}),
      isVisible: () => true,
      getPin: () => null,
      getWidth: () => 100,
      getVisibleIndex: () => 0,
    });
    sink.emit('resized', {
      source: 'api', finished: true, column: null,
      columns: [column('name'), column('city')],
    });
    sink.emit('resized', {
      id: 'name', width: 120, source: 'api', finished: true,
      column: column('name'), columns: [column('name')],
    });
    const multiple = emit.mock.calls[0]![1] as Record<string, unknown>;
    const single = emit.mock.calls[1]![1] as Record<string, unknown>;
    expect(multiple).toMatchObject({
      source: 'api', finished: true, column: null, flexColumns: null,
    });
    expect((multiple.columns as Array<{ colId: string }>).map(c => c.colId)).toEqual(['name', 'city']);
    expect(single).toMatchObject({ finished: true, flexColumns: null });
    expect(single).not.toHaveProperty('id');
    expect(single).not.toHaveProperty('width');
    expect(single).not.toHaveProperty('columnId');
    expect((single.column as { colId: string }).colId).toBe('name');
    expect((single.columns as unknown[])).toHaveLength(1);
  });

  it('translates sort batches to columns without a singular column or columnId', () => {
    const { sink, emit } = setup();
    const column = (id: string) => ({
      getId: () => id,
      getDef: () => ({}),
      isVisible: () => true,
      getPin: () => null,
      getWidth: () => 80,
      getVisibleIndex: () => 0,
    });
    sink.emit('sort', { source: 'api', columns: [column('name'), column('score')] });
    const event = emit.mock.calls[0]![1] as Record<string, unknown>;
    expect(event.source).toBe('api');
    expect((event.columns as Array<{ colId: string }>).map(c => c.colId)).toEqual(['name', 'score']);
    expect(event).not.toHaveProperty('column');
    expect(event).not.toHaveProperty('columnId');
    expect(event).not.toHaveProperty('id');
  });

  it('batches moved columns and emits a clean reset envelope', () => {
    const { sink, emit } = setup();
    const column = (id: string) => ({
      getId: () => id, getDef: () => ({}), isVisible: () => true,
      getPin: () => null, getWidth: () => 80, getVisibleIndex: () => 0,
    });
    sink.emit('moved', {
      toIndex: 0, finished: true, source: 'api', column: null,
      columns: [column('score'), column('rank')],
    });
    sink.emit('reset', { source: 'api' });
    const moved = emit.mock.calls[0]![1] as Record<string, unknown>;
    const reset = emit.mock.calls[1]![1] as Record<string, unknown>;
    expect(moved).toMatchObject({ toIndex: 0, finished: true, source: 'api', column: null });
    expect((moved.columns as Array<{ colId: string }>).map(c => c.colId)).toEqual(['score', 'rank']);
    expect(moved).not.toHaveProperty('id');
    expect(moved).not.toHaveProperty('columnId');
    expect(reset).toMatchObject({ type: 'columnsReset', source: 'api' });
    expect(reset).not.toHaveProperty('column');
  });

  it('passes non-column payload values through untouched', () => {
    const { sink, emit } = setup();
    sink.emit('reset', { note: 'all' });
    expect(emit.mock.calls[0]![1]).toMatchObject({ type: 'columnsReset', note: 'all' });
  });
});
