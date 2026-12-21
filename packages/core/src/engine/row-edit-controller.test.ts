import { describe, expect, it, vi } from 'vitest';
import { RowEditSession } from './row-edit';
import { RowEditController } from './row-edit-controller';
import type { RowEditEventTokens, RowEditControllerOptions } from './row-edit-controller';
import type { RowEditPlacement, RowEditResult } from './row-edit';
import type { CellValue } from './protocol';

const tokens: RowEditEventTokens = {
  rowStarted: 'rowEditingStarted',
  rowStopped: 'rowEditingStopped',
  cellStarted: 'cellEditingStarted',
  cellStopped: 'cellEditingStopped',
  cellValueChanged: 'cellValueChanged',
  rowValueChanged: 'rowValueChanged',
};

const placement: RowEditPlacement = { rowId: 'r1', rowIndex: 1 };

const columns = [
  { columnId: 'name', field: 'name', baseline: 'Ada', numeric: false },
  { columnId: 'city', field: 'city', baseline: undefined, numeric: false },
  { columnId: 'score', field: 'score', baseline: 10, numeric: true },
  { columnId: 'upper', baseline: 'ADA', numeric: false },
];

function openSession(): RowEditSession {
  const session = new RowEditSession();
  session.start(placement, columns);
  return session;
}

function harness(mutate?: RowEditControllerOptions['mutate']) {
  const events: Array<{ type: string; props: Record<string, unknown> }> = [];
  const optionHandlers = {
    onRowEditingStarted: vi.fn(),
    onRowEditingStopped: vi.fn(),
    onCellEditingStarted: vi.fn(),
    onCellEditingStopped: vi.fn(),
    onCellValueChanged: vi.fn(),
    onRowValueChanged: vi.fn(),
  };
  const controller = new RowEditController({
    tokens,
    emit: (type, props) => events.push({ type, props }),
    optionEvents: () => optionHandlers as unknown as Record<string, unknown>,
    api: { tag: 'api' },
    context: () => ({ tag: 'context' }),
    ...(mutate ? { mutate } : {}),
  });
  return { events, optionHandlers, controller };
}

describe('RowEditController start events', () => {
  it('emits row and cell started payloads with an own rowPinned key', () => {
    const { events, controller } = harness();
    const row = { name: 'Ada' };
    controller.notifyRowStarted(placement, row);
    controller.notifyCellStarted(placement, row, 'name', 'Ada');
    expect(events.map(event => event.type)).toEqual(['rowEditingStarted', 'cellEditingStarted']);
    const rowEvent = events[0]!.props;
    expect(rowEvent.data).toBe(row); expect(rowEvent.rowIndex).toBe(1);
    expect(Object.prototype.hasOwnProperty.call(rowEvent, 'rowPinned')).toBe(true); expect(rowEvent.rowPinned).toBeUndefined();
    expect(rowEvent.api).toEqual({ tag: 'api' }); expect(rowEvent.context).toEqual({ tag: 'context' });
    expect(events[1]!.props.columnId).toBe('name'); expect(events[1]!.props.value).toBe('Ada');
  });

  it('passes pinned placement through and mirrors option callbacks', () => {
    const { events, optionHandlers, controller } = harness();
    controller.notifyRowStarted({ rowId: 'pt1', rowIndex: 0, rowPinned: 'top' }, {});
    expect(events[0]!.props.rowPinned).toBe('top');
    expect(optionHandlers.onRowEditingStarted).toHaveBeenCalledOnce(); expect(optionHandlers.onRowEditingStarted).toHaveBeenCalledWith(events[0]!.props);
  });
});

describe('RowEditController commit', () => {
  it('flushes value changes, stops, row change and row stop in contract order', () => {
    const { events, optionHandlers, controller } = harness();
    const session = openSession();
    session.setText('name', 'Grace'); session.setText('score', '11');
    const row: Record<string, CellValue | undefined> = { name: 'Ada', score: 10 };
    const result = session.commit() as RowEditResult; controller.commit(result, row);

    expect(events.map(event => event.type)).toEqual([
      'cellValueChanged', 'cellValueChanged',
      'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped',
      'rowValueChanged', 'rowEditingStopped',
    ]);
    expect(row.name).toBe('Grace');
    expect(row.score).toBe(11);

    const valueEvent = events[0]!.props;
    expect(valueEvent.source).toBe('edit'); expect(valueEvent.columnId).toBe('name');
    expect(valueEvent.oldValue).toBe('Ada'); expect(valueEvent.newValue).toBe('Grace');
    expect(valueEvent.newRawValue).toBe('Grace'); expect(valueEvent.value).toBe('Grace');

    const stopped = events[2]!.props;
    expect(stopped.columnId).toBe('name');
    expect(stopped.newValue).toBe('Grace');
    expect(stopped.value).toBe('Grace');
    expect(stopped.valueChanged).toBe(true);
    expect(optionHandlers.onCellValueChanged).toHaveBeenCalledTimes(2);
    expect(optionHandlers.onRowValueChanged).toHaveBeenCalledOnce();
    expect(optionHandlers.onRowEditingStopped).toHaveBeenCalledOnce();
  });

  it('never emits cellValueChanged for a getter-only draft but still flags the stop', () => {
    const mutate = vi.fn(() => true);
    const { events, controller } = harness(mutate);
    const session = openSession();
    session.setText('upper', 'LOVELACE');
    const row: Record<string, CellValue | undefined> = { name: 'Ada' };
    controller.commit(session.commit() as RowEditResult, row);
    expect(mutate).not.toHaveBeenCalled();
    expect(events.some(event => event.type === 'cellValueChanged')).toBe(false);
    const upperStop = events.find(event => event.props.columnId === 'upper')!.props;
    expect(upperStop.valueChanged).toBe(true);
    expect(upperStop.value).toBe('LOVELACE');
    expect(events.some(event => event.type === 'rowValueChanged')).toBe(true);
    expect(row.name).toBe('Ada');
  });

  it('never writes or emits a value event for an empty field', () => {
    const { events, controller } = harness();
    const session = new RowEditSession();
    session.start(placement, [{ columnId: 'blank', field: '', baseline: '', numeric: false }]); session.setText('blank', 'Changed');
    const row: Record<string, CellValue | undefined> = { '': 'Blank' };
    controller.commit(session.commit() as RowEditResult, row);
    expect(row['']).toBe('Blank'); expect(events.some(event => event.type === 'cellValueChanged')).toBe(false);
  });

  it('skips value events when a mutate vetoes the write', () => {
    const { events, controller } = harness(() => false);
    const session = openSession();
    session.setText('name', 'Grace');
    const row: Record<string, CellValue | undefined> = { name: 'Ada' };
    controller.commit(session.commit() as RowEditResult, row);
    expect(events.some(event => event.type === 'cellValueChanged')).toBe(false);
    expect(row.name).toBe('Ada');
    const nameStop = events.find(event => event.props.columnId === 'name')!.props;
    expect(nameStop.valueChanged).toBe(true);
    expect(events.some(event => event.type === 'rowValueChanged')).toBe(true);
  });

  it('a no-change commit emits only stops and the row stop', () => {
    const { events, controller } = harness();
    const session = openSession();
    const result = session.commit() as RowEditResult;
    controller.commit(result, { name: 'Ada', score: 10 });
    expect(events.map(event => event.type)).toEqual([
      'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped',
      'rowEditingStopped',
    ]);
    for (const event of events.slice(0, 4)) {
      expect(event.props.valueChanged).toBe(false);
    }
    // The missing-field column (city) keeps the whole value triple own-keyed,
    // each member present but undefined.
    const cityStop = events.find(event => event.props.columnId === 'city')!.props;
    for (const key of ['oldValue', 'newValue', 'value'] as const) {
      expect(Object.prototype.hasOwnProperty.call(cityStop, key)).toBe(true);
      expect(cityStop[key]).toBeUndefined();
    }
    const nameStop = events.find(event => event.props.columnId === 'name')!.props;
    expect(nameStop.oldValue).toBe('Ada');
    expect(nameStop.newValue).toBe('Ada');
  });

  it('keeps an own undefined oldValue on missing-field changes with the new value keys', () => {
    const { events, controller } = harness();
    const session = openSession();
    session.setText('city', 'Paris');
    const row: Record<string, CellValue | undefined> = { name: 'Ada', score: 10 };
    controller.commit(session.commit() as RowEditResult, row);

    const valueEvent = events.find(event => event.type === 'cellValueChanged')!.props;
    expect(valueEvent.columnId).toBe('city');
    expect(Object.prototype.hasOwnProperty.call(valueEvent, 'oldValue')).toBe(true);
    expect(valueEvent.oldValue).toBeUndefined(); expect(valueEvent.newValue).toBe('Paris');
    expect(valueEvent.newRawValue).toBe('Paris'); expect(valueEvent.value).toBe('Paris');

    const cityStop = events.find(
      event => event.type === 'cellEditingStopped' && event.props.columnId === 'city',
    )!.props;
    expect(Object.prototype.hasOwnProperty.call(cityStop, 'oldValue')).toBe(true);
    expect(cityStop.oldValue).toBeUndefined();
    expect(cityStop.newValue).toBe('Paris');
    expect(cityStop.value).toBe('Paris');
    expect(cityStop.valueChanged).toBe(true);
    expect(row.city).toBe('Paris');
  });
});

describe('RowEditController cancel', () => {
  it('stops every editor with an own undefined newValue and never mutates', () => {
    const { events, optionHandlers, controller } = harness();
    const session = openSession();
    session.setText('name', 'Grace');
    const row: Record<string, CellValue | undefined> = { name: 'Ada', score: 10 };
    const result = session.cancel() as RowEditResult;
    controller.cancel(result, row);

    expect(events.map(event => event.type)).toEqual([
      'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped',
      'rowEditingStopped',
    ]);
    for (const event of events.slice(0, 4)) {
      const props = event.props;
      expect(props.valueChanged).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(props, 'newValue')).toBe(true);
      expect(props.newValue).toBeUndefined();
      expect(props.value).toBe(props.oldValue);
    }
    expect(row.name).toBe('Ada');
    expect(optionHandlers.onCellValueChanged).not.toHaveBeenCalled();
    expect(optionHandlers.onRowValueChanged).not.toHaveBeenCalled();
    expect(optionHandlers.onRowEditingStopped).toHaveBeenCalledOnce();
    // A missing-field cancel still carries all three own keys, all undefined.
    const cityStop = events.find(event => event.props.columnId === 'city')!.props;
    for (const key of ['oldValue', 'newValue', 'value']) {
      expect(Object.prototype.hasOwnProperty.call(cityStop, key)).toBe(true);
      expect(cityStop[key]).toBeUndefined();
    }
  });
});

describe('RowEditController commit with a same-id data swap', () => {
  it('reports the swapped-in live value as oldValue while the stop keeps the editor baseline', () => {
    const { events, controller } = harness();
    const session = openSession();
    session.setText('name', 'DRAFT');
    // The node object is replaced underneath the open editors before commit;
    // v37 reads oldValue from the live node at flush time.
    const liveRow: Record<string, CellValue | undefined> = { name: 'MUTATED_NAME', score: 10 };
    controller.commit(session.commit() as RowEditResult, liveRow);

    const valueEvent = events.find(event => event.type === 'cellValueChanged')!.props;
    expect(valueEvent.oldValue).toBe('MUTATED_NAME'); expect(valueEvent.newValue).toBe('DRAFT');
    expect(valueEvent.value).toBe('DRAFT'); expect(liveRow.name).toBe('DRAFT');

    const nameStop = events.find(
      event => event.type === 'cellEditingStopped' && event.props.columnId === 'name',
    )!.props;
    expect(nameStop.oldValue).toBe('Ada');
  });

  it('suppresses the self-equal cellValueChanged when a swap lands the live value on the draft', () => {
    const { events, controller } = harness();
    const session = openSession();
    session.setText('name', 'MUTATED_NAME');
    // Same-id swap writes exactly the drafted value before the commit flushes.
    const liveRow: Record<string, CellValue | undefined> = { name: 'MUTATED_NAME', score: 10 };
    controller.commit(session.commit() as RowEditResult, liveRow);

    expect(events.some(event => event.type === 'cellValueChanged')).toBe(false);
    const nameStop = events.find(event => event.props.columnId === 'name')!.props;
    expect(nameStop.oldValue).toBe('Ada'); expect(nameStop.newValue).toBe('MUTATED_NAME');
    expect(nameStop.value).toBe('MUTATED_NAME'); expect(nameStop.valueChanged).toBe(true);
    expect(events.some(event => event.type === 'rowValueChanged')).toBe(true);
    expect(liveRow.name).toBe('MUTATED_NAME');
  });
});

describe('RowEditController row-model seam cancel', () => {
  it('carries the dirty draft as value on a body node and keeps its row index', () => {
    const { events, optionHandlers, controller } = harness();
    const session = openSession();
    session.setText('name', 'DIRTY');
    const row = { id: 'r1', name: 'Ada' };
    controller.cancelFromRowModel(session.cancel() as RowEditResult, row);

    expect(events.map(event => event.type)).toEqual([
      'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped',
      'rowEditingStopped',
    ]);
    const nameStop = events.find(event => event.props.columnId === 'name')!.props;
    expect(nameStop.value).toBe('DIRTY'); expect(nameStop.oldValue).toBe('Ada');
    expect(nameStop.newValue).toBeUndefined(); expect(nameStop.valueChanged).toBe(false);
    expect(nameStop.rowIndex).toBe(1);
    for (const event of events) {
      expect(event.props.rowIndex).toBe(1);
      expect(event.type).not.toBe('cellValueChanged');
    }
    expect(row.name).toBe('Ada');
    expect(optionHandlers.onCellValueChanged).not.toHaveBeenCalled();
    expect(optionHandlers.onRowValueChanged).not.toHaveBeenCalled();
  });

  it('nulls every row index for a detached pinned node while keeping rowPinned', () => {
    const { events, controller } = harness();
    const session = new RowEditSession();
    const pinnedPlacement: RowEditPlacement = { rowId: 'pt1', rowIndex: 0, rowPinned: 'top' };
    session.start(pinnedPlacement, columns);
    session.setText('name', 'X');
    controller.cancelFromRowModel(session.cancel() as RowEditResult, { id: 'pt1', name: 'TOP' });

    expect(events).toHaveLength(5);
    for (const event of events) {
      expect(event.props.rowIndex).toBeNull();
      expect(event.props.rowPinned).toBe('top');
    }
    const nameStop = events.find(event => event.props.columnId === 'name')!.props;
    expect(nameStop.value).toBe('X');
    expect(nameStop.valueChanged).toBe(false);
  });

  it('reports the baseline as value for an emptied box instead of its null coerced draft', () => {
    const { events, controller } = harness();
    const session = openSession();
    session.setText('name', ''); // defined baseline 'Ada': empty box coerces to null
    controller.cancelFromRowModel(session.cancel() as RowEditResult, { id: 'r1', name: 'Ada' });

    const nameStop = events.find(event => event.props.columnId === 'name')!.props;
    expect(nameStop.value).toBe('Ada');
    expect(nameStop.oldValue).toBe('Ada');
    expect(nameStop.newValue).toBeUndefined();
    expect(nameStop.valueChanged).toBe(false);
  });

  it('reports raw empty text for a dirty valueGetter-only editor instead of the baseline', () => {
    const { events, controller } = harness();
    const session = openSession();
    session.setText('upper', ''); // baseline 'ADA', getter-only: the emptied box stays ""
    controller.cancelFromRowModel(session.cancel() as RowEditResult, { id: 'r1', name: 'Ada' });
    const upperStop = events.find(event => event.props.columnId === 'upper')!.props;
    expect(upperStop.value).toBe('');
    expect(upperStop.oldValue).toBe('ADA');
  });

  it('treats -0 and +0 as equal: no value or row event, stop valueChanged false', () => {
    const { events, controller } = harness();
    const session = new RowEditSession();
    session.start(placement, [{ columnId: 'score', field: 'score', baseline: -0, numeric: true }]);
    session.setText('score', '0');
    controller.commit(session.commit() as RowEditResult, { score: -0 });
    expect(events.map(event => event.type)).toEqual(['cellEditingStopped', 'rowEditingStopped']);
    expect(events[0]!.props.valueChanged).toBe(false);
  });

  it('flushes an untouched NaN box as a NaN value event and a changed stop', () => {
    const { events, controller } = harness();
    const session = new RowEditSession();
    session.start(placement, [{ columnId: 'score', field: 'score', baseline: NaN, numeric: true }]);
    controller.commit(session.commit() as RowEditResult, { score: NaN });
    expect(events.map(event => event.type)).toEqual(['cellValueChanged', 'cellEditingStopped', 'rowValueChanged', 'rowEditingStopped']);
    const cvc = events[0]!.props;
    for (const key of ['oldValue', 'newValue', 'newRawValue', 'value'] as const) expect(cvc[key]).toBeNaN();
    expect(events[1]!.props.value).toBeNaN();
    expect(events[1]!.props.valueChanged).toBe(true);
  });
});
