import type { BatchCellCoord, CellValue } from '@opengrid-ui/core';
import { describe, expect, it, vi } from 'vitest';
import { createBatchController } from './batch-controller';
import type { BatchController } from './batch-controller';
import type { CompatBatchMeta } from './batch-types';
import type { CompatGridApi, CompatGridOptions, CompatRow } from '../types';

const api = { gridId: 'api' } as unknown as CompatGridApi;

interface Harness {
  controller: BatchController;
  events: Array<Record<string, unknown>>;
  emit: ReturnType<typeof vi.fn>;
  options: CompatGridOptions;
}

function setup(options: CompatGridOptions = {}): Harness {
  const events: Array<Record<string, unknown>> = [];
  const emit = vi.fn((type: string, props: Record<string, unknown>) => {
    events.push({ type, ...props });
    return true;
  });
  const controller: BatchController = createBatchController({ api, options: () => options, emit });
  return { controller, events, emit, options };
}

function meta(row: CompatRow, rowIndex: number, extra: Partial<CompatBatchMeta> = {}): CompatBatchMeta {
  return { row, rowIndex, ...extra };
}

function stage(
  controller: BatchController,
  columnId: string,
  oldValue: CellValue,
  newValue: CellValue,
  metum: CompatBatchMeta,
): void {
  controller.session.stage(`r${metum.rowIndex}-${columnId}`, columnId, oldValue, newValue, metum);
}

function cellRef(overrides: Partial<BatchCellCoord> = {}): BatchCellCoord {
  return {
    row: { name: 'alpha' },
    rowIndex: 0,
    columnId: 'name',
    value: 'alpha',
    ...overrides,
  };
}

describe('BatchController lifecycle gating', () => {
  it('flips isActive on start and treats a repeated start as a no-op', () => {
    const { controller } = setup();
    expect(controller.isActive()).toBe(false);
    controller.start();
    expect(controller.isActive()).toBe(true);
    controller.start();
    expect(controller.isActive()).toBe(true);
  });

  it('emits nothing on commit or cancel without an active session', () => {
    const { controller, events } = setup();
    controller.commit();
    controller.cancel();
    expect(events).toEqual([]);
  });

  it('ends a zero-edit session silently on both commit and cancel', () => {
    const first = setup();
    first.controller.start();
    first.controller.commit();
    expect(first.events).toEqual([]);
    expect(first.controller.isActive()).toBe(false);

    const second = setup();
    second.controller.start();
    second.controller.cancel();
    expect(second.events).toEqual([]);
    expect(second.controller.isActive()).toBe(false);
  });

  it('resets mid-batch silently: no stopped event, session dropped', () => {
    const { controller, events } = setup();
    const row: CompatRow = { name: 'alpha' };
    controller.start();
    stage(controller, 'name', 'alpha', 'beta', meta(row, 0, { field: 'name' }));
    controller.reset();
    expect(events).toEqual([]);
    expect(controller.isActive()).toBe(false);
    expect(row.name).toBe('alpha');
    // A post-destroy commit stays silent because the session is gone.
    controller.commit();
    expect(events).toEqual([]);
  });
});

describe('BatchController commit', () => {
  it('mutates staged fields, emits one cellValueChanged per cell, then one stopped event', () => {
    const { controller, events } = setup();
    const first: CompatRow = { name: 'alpha', city: 'Berlin' };
    const second: CompatRow = { name: 'bravo', city: 'Paris' };
    controller.start();
    stage(controller, 'name', 'alpha', 'ALPHA', meta(first, 0, { field: 'name' }));
    stage(controller, 'city', 'Paris', 'Lyon', meta(second, 1, { field: 'city' }));
    controller.commit();

    expect(first.name).toBe('ALPHA');
    expect(second.city).toBe('Lyon');
    expect(events.map(e => e.type)).toEqual([
      'cellValueChanged',
      'cellValueChanged',
      'batchEditingStopped',
    ]);
    const stopped = events[2]!;
    expect(Object.keys(stopped).sort()).toEqual(['api', 'changes', 'context', 'type']);
    const changes = stopped.changes as Array<Record<string, unknown>>;
    expect(changes).toHaveLength(2);
    expect(changes.map(c => c.columnId)).toEqual(['name', 'city']);
  });

  it('keeps the pre-batch baseline when the same cell is staged twice', () => {
    const { controller, events } = setup();
    const row: CompatRow = { name: 'alpha' };
    controller.start();
    stage(controller, 'name', 'alpha', 'beta', meta(row, 0, { field: 'name' }));
    stage(controller, 'name', 'beta', 'gamma', meta(row, 0, { field: 'name' }));
    controller.commit();
    const changes = (events[1] as { changes: Array<Record<string, unknown>> }).changes;
    expect(changes).toHaveLength(1);
    expect(changes[0]!.oldValue).toBe('alpha');
    expect(changes[0]!.newValue).toBe('gamma');
  });

  it('reports getter-only intents in changes but never mutates or emits cellValueChanged', () => {
    const { controller, events } = setup();
    const row: CompatRow = { name: 'alpha' };
    controller.start();
    stage(controller, 'upper', 'ALPHA', 'BETA', meta(row, 0));
    controller.commit();
    expect(row).toEqual({ name: 'alpha' });
    expect(events.map(e => e.type)).toEqual(['batchEditingStopped']);
    const changes = (events[0] as { changes: CompatRow[] }).changes;
    expect(changes).toHaveLength(1);
    expect(changes[0]!.columnId).toBe('upper');
  });

  it('carries own-enumerable rowPinned and container-local indices on every change record', () => {
    const { controller, events } = setup();
    const normal: CompatRow = { name: 'alpha' };
    const pinned: CompatRow = { name: 'top-row' };
    controller.start();
    stage(controller, 'name', 'alpha', 'beta', meta(normal, 2, { field: 'name' }));
    stage(controller, 'name', 'top-row', 'edited', meta(pinned, 0, { field: 'name', rowPinned: 'top' }));
    controller.commit();
    const changes = (events[2] as { changes: Array<Record<string, unknown>> }).changes;
    const [normalChange, pinnedChange] = changes;
    expect(Object.keys(normalChange!).sort()).toEqual(['columnId', 'newValue', 'oldValue', 'rowIndex', 'rowPinned']);
    expect(normalChange!.rowPinned).toBeUndefined();
    expect(JSON.stringify(normalChange)).not.toContain('rowPinned');
    expect(pinnedChange!.rowPinned).toBe('top');
    expect(pinnedChange!.rowIndex).toBe(0);
  });

  it('shapes cellValueChanged like the v37 edit event', () => {
    const { controller, events } = setup();
    const row: CompatRow = { name: 'alpha' };
    controller.start();
    stage(controller, 'name', 'alpha', 42, meta(row, 3, { field: 'name' }));
    controller.commit();
    const changed = events[0]!;
    expect(changed.source).toBe('edit');
    expect(changed.oldValue).toBe('alpha');
    expect(changed.newValue).toBe(42);
    expect(changed.newRawValue).toBe(42);
    expect(changed.value).toBe(42);
    expect(changed.data).toBe(row);
    expect(changed.rowIndex).toBe(3);
  });

  it('invokes the onBatchEditingStopped option callback with the same payload', () => {
    const onStopped = vi.fn();
    const { controller } = setup({ onBatchEditingStopped: onStopped });
    const row: CompatRow = { name: 'alpha' };
    controller.start();
    stage(controller, 'name', 'alpha', 'beta', meta(row, 0, { field: 'name' }));
    controller.commit();
    expect(onStopped).toHaveBeenCalledOnce();
    expect(onStopped.mock.calls[0]![0]).toMatchObject({ type: 'batchEditingStopped' });
  });
});

describe('BatchController cancel', () => {
  it('discards staged work, reverts nothing (rowData untouched), and reports changes: []', () => {
    const onStopped = vi.fn();
    const { controller, events } = setup({ onBatchEditingStopped: onStopped });
    const row: CompatRow = { name: 'alpha' };
    controller.start();
    stage(controller, 'name', 'alpha', 'beta', meta(row, 0, { field: 'name' }));
    controller.cancel();
    expect(row.name).toBe('alpha');
    expect(controller.isActive()).toBe(false);
    expect(events.map(e => e.type)).toEqual(['batchEditingStopped']);
    expect((events[0] as { changes: unknown[] }).changes).toEqual([]);
    expect(onStopped.mock.calls[0]![0]).toMatchObject({ changes: [] });
  });
});

describe('BatchController editor events', () => {
  it('notifyStarted emits the started event and the option callback with exact keys', () => {
    const onStarted = vi.fn();
    const { controller, events } = setup({ onBatchEditingStarted: onStarted });
    controller.notifyStarted();
    expect(events.map(e => e.type)).toEqual(['batchEditingStarted']);
    expect(Object.keys(events[0]!).sort()).toEqual(['api', 'context', 'type']);
    expect(onStarted).toHaveBeenCalledOnce();
  });

  it('notifyEditorStarted emits the v37 cellEditingStarted key set', () => {
    const { controller, events } = setup();
    controller.notifyEditorStarted(cellRef());
    expect(Object.keys(events[0]!).sort()).toEqual([
      'api', 'columnId', 'context', 'data', 'rowIndex', 'rowPinned', 'type', 'value',
    ]);
    expect(events[0]!.rowPinned).toBeUndefined();
  });

  it('notifyEditorStopped on cancel keeps the value keys with the discarded editor text', () => {
    const { controller, events } = setup();
    controller.notifyEditorStopped(cellRef(), 'cancel', 'discarded', 'alpha');
    expect(events[0]!.type).toBe('cellEditingStopped');
    expect(events[0]!.value).toBe('discarded');
    expect(events[0]!.oldValue).toBe('alpha');
    expect(events[0]!.valueChanged).toBe(false);
    expect(events[0]).toHaveProperty('newValue');
    expect(events[0]!.newValue).toBeUndefined();
  });

  it('notifyEditorStopped on save carries valueChanged/newValue/oldValue', () => {
    const { controller, events } = setup();
    controller.notifyEditorStopped(cellRef(), 'save', 'beta', 'alpha');
    expect(events[0]!.valueChanged).toBe(true);
    expect(events[0]!.newValue).toBe('beta');
    expect(events[0]!.oldValue).toBe('alpha');
  });

  it('forwards pinned placement through editor events', () => {
    const { controller, events } = setup();
    controller.notifyEditorStarted(cellRef({ rowPinned: 'bottom', rowIndex: 1 }));
    expect(events[0]!.rowPinned).toBe('bottom');
    expect(events[0]!.rowIndex).toBe(1);
  });
});

describe('BatchController immediate commits', () => {
  it('writes through and emits when the column has a field', () => {
    const { controller, events } = setup();
    const row: CompatRow = { name: 'alpha' };
    controller.notifyImmediate({
      rowId: 'r0',
      columnId: 'name',
      oldValue: 'alpha',
      newValue: 'beta',
      meta: meta(row, 0, { field: 'name' }),
    });
    expect(row.name).toBe('beta');
    expect(events.map(e => e.type)).toEqual(['cellValueChanged']);
  });

  it('silently ignores getter-only columns', () => {
    const { controller, events } = setup();
    const row: CompatRow = { name: 'alpha' };
    controller.notifyImmediate({
      rowId: 'r0',
      columnId: 'upper',
      oldValue: 'ALPHA',
      newValue: 'BETA',
      meta: meta(row, 0),
    });
    expect(row).toEqual({ name: 'alpha' });
    expect(events).toEqual([]);
  });
});
