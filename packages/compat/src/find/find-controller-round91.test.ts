import { describe, expect, it, vi } from 'vitest';
import type { CompatGetFindTextParams, CompatGridApi, CompatGridOptions } from '../types';
import type { CompatRow } from '../row';
import { FindController } from './find-controller';

interface Row extends CompatRow {
  id: string;
  name?: string;
}

const api = { gridId: 'api91' } as unknown as CompatGridApi;
const text = (params: CompatGetFindTextParams) => params.value as string | null;

function controller(options: CompatGridOptions<Row>) {
  const emit = vi.fn();
  const find = new FindController<Row>({
    options,
    api,
    emit,
    scroll: vi.fn(),
  });
  return { emit, find };
}

describe('round91 failed nested refresh generations', () => {
  it('commits the outer search after a caught failed inner findRefresh', () => {
    let phase = 0;
    const row = { id: 'rE1b', name: 'TargetE1b' };
    const { emit, find } = controller({
      rowData: [row],
      columnDefs: [{
        colId: 'cE1b',
        field: 'name',
        getFindText(params) {
          if (phase === 1 && params.data?.id === row.id) {
            phase = 2;
            expect(() => find.engine.refresh(true)).toThrow('innerRefreshBoomE1b');
          } else if (phase === 2) {
            phase = 3;
            throw new Error('innerRefreshBoomE1b');
          }
          return text(params);
        },
      }],
    });
    emit.mockClear();

    phase = 1;
    expect(() => find.setGridOption('findSearchValue', row.name)).not.toThrow();

    expect(find.engine.totalMatches).toBe(1);
    expect(find.engine.searchValue).toBe('targete1b');
    expect(emit).toHaveBeenCalledOnce();
    expect(emit.mock.calls[0]?.[1]).toMatchObject({ type: 'findChanged', totalMatches: 1 });
  });
});

describe('round91 notifications after an outer throw', () => {
  it('flushes a successful inner row commit without restoring the outer model', () => {
    let phase = 0;
    const initialRow = { id: 'initN1', name: 'InitRowN1' };
    const outerRow = { id: 'outN1', name: 'OuterRowN1' };
    const innerRows = [
      { id: 'inN1a', name: 'InnerWinN1' },
      { id: 'inN1b', name: 'InnerWinN1' },
    ];
    const { emit, find } = controller({
      rowData: [initialRow],
      findSearchValue: 'InnerWinN1',
      columnDefs: [{
        colId: 'cN1',
        field: 'name',
        getFindText(params) {
          if (phase === 1 && params.data?.id === outerRow.id) {
            phase = 2;
            find.setGridOption('rowData', innerRows);
            throw new Error('outerBoomN1');
          }
          return text(params);
        },
      }],
    });
    const listener = vi.fn();
    find.engine.subscribe(listener);
    emit.mockClear();

    phase = 1;
    expect(() => find.setGridOption('rowData', [outerRow])).toThrow('outerBoomN1');

    expect(find.getGridOption('rowData')).toMatchObject(innerRows);
    expect(find.engine.resolveNode(innerRows[0] as Row)).not.toBeNull();
    expect(find.engine.resolveNode(outerRow)).toBeNull();
    expect(find.engine.totalMatches).toBe(2);
    expect(listener).toHaveBeenCalledOnce();
    expect(emit).toHaveBeenCalledOnce();
    expect(emit.mock.calls[0]?.[1]).toMatchObject({ totalMatches: 2 });
  });

  it('flushes the restored-model compensation after an inner search success', () => {
    let phase = 0;
    const initialRow = { id: 'initN2', name: 'InitRowN2' };
    const outerRow = { id: 'outN2', name: 'OuterRowN2' };
    const { emit, find } = controller({
      rowData: [initialRow],
      findSearchValue: initialRow.name,
      columnDefs: [{
        colId: 'cN2',
        field: 'name',
        getFindText(params) {
          if (phase === 1 && params.data?.id === outerRow.id) {
            phase = 2;
            find.setGridOption('findSearchValue', '');
            throw new Error('outerBoomN2');
          }
          return text(params);
        },
      }],
    });
    emit.mockClear();

    phase = 1;
    expect(() => find.setGridOption('rowData', [outerRow])).toThrow('outerBoomN2');

    expect(find.getGridOption('findSearchValue')).toBe('');
    expect(find.engine.resolveNode(initialRow)).not.toBeNull();
    expect(find.engine.resolveNode(outerRow)).toBeNull();
    expect(find.engine.totalMatches).toBe(0);
    expect(find.engine.activeMatch).toBeUndefined();
    expect(emit).toHaveBeenCalledOnce();
    expect(emit.mock.calls[0]?.[1]).toMatchObject({ totalMatches: 0 });
  });

  it('preserves the outer error and clears stale matches when compensation throws', () => {
    let phase = 0;
    const initialRow = { id: 'initC1', name: 'InitC1' };
    const outerRow = { id: 'outC1', name: 'MatchC1' };
    const { find } = controller({
      rowData: [initialRow],
      findSearchValue: initialRow.name,
      columnDefs: [{
        colId: 'cC1',
        field: 'name',
        getFindText(params) {
          if (phase === 1 && params.data?.id === outerRow.id) {
            phase = 2;
            find.setGridOption('findSearchValue', outerRow.name);
            phase = 3;
            throw new Error('outerBoomC1');
          }
          if (phase === 3 && params.data?.id === initialRow.id) {
            phase = 4;
            throw new Error('compensatingBoomC1');
          }
          return text(params);
        },
      }],
    });

    phase = 1;
    expect(() => find.setGridOption('rowData', [outerRow])).toThrow('outerBoomC1');

    expect(find.engine.resolveNode(initialRow)).not.toBeNull();
    expect(find.engine.resolveNode(outerRow)).toBeNull();
    expect(find.engine.totalMatches).toBe(0);
    expect(find.engine.activeMatch).toBeUndefined();
    expect(() => find.engine.next()).not.toThrow();
    expect(find.engine.activeMatch).toBeUndefined();
  });
});
