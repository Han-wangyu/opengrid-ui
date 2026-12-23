import { describe, expect, it, vi } from 'vitest';
import type { ColumnReorderingOptions, GridColumn } from '@opengrid-ui/core';
import type { CompatRow } from '../types';
import { createCompatColumnMenu } from './create-feature';
import { applyCompatMenu } from './menu-props';
import type { CompatGridApi } from '../types';

const api = { getGridId: () => 'grid-1' } as CompatGridApi;

function column(id: string): GridColumn<CompatRow> {
  return { id, header: id.toUpperCase() };
}

describe('applyCompatMenu', () => {
  it('returns the columns untouched with null props without a feature', () => {
    const columns = [column('a'), column('b')];
    expect(applyCompatMenu(columns, null)).toEqual({ columns, props: null });
  });

  it('prunes hidden columns and supplies the controlled grid-props fragment', () => {
    const feature = createCompatColumnMenu({
      api,
      liveOptions: () => ({ columnDefs: [{ colId: 'a' }, { colId: 'b', hide: true }], context: {} }),
      emit: vi.fn(),
      emitOption: vi.fn(),
    }).feature;
    const { columns, props } = applyCompatMenu([column('a'), column('b')], feature);
    expect(columns.map(item => item.id)).toEqual(['a']);
    expect(props).not.toBeNull();
    expect(Object.keys(props ?? {})).toEqual(['sorting', 'onSortChange', 'columnReordering', 'headerMenu']);
    expect(props?.headerMenu).toBe(feature.headerSeam);
    expect((props?.columnReordering as ColumnReorderingOptions | undefined)?.order).toEqual(['a']);
  });

  it('routes UI placement changes through the store', () => {
    const feature = createCompatColumnMenu({
      api,
      liveOptions: () => ({ columnDefs: [{ colId: 'a' }, { colId: 'b' }], context: {} }),
      emit: vi.fn(),
      emitOption: vi.fn(),
    }).feature;
    const { props } = applyCompatMenu([column('a'), column('b')], feature);
    (props?.columnReordering as ColumnReorderingOptions | undefined)
      ?.onOrderChange?.(['b', 'a'], 'a', { target: 'b', side: 'after' });
    expect(feature.getStore().visibleOrder()).toEqual(['b', 'a']);
  });

  it('removes the definition pin from projection after live unpinning', () => {
    const feature = createCompatColumnMenu({
      api,
      liveOptions: () => ({ columnDefs: [{ colId: 'a', pinned: 'left' }], context: {} }),
      emit: vi.fn(),
      emitOption: vi.fn(),
    }).feature;
    const definitions = [{ ...column('a'), pin: 'left' as const }];
    expect(applyCompatMenu(definitions, feature).columns[0]?.pin).toBe('left');
    feature.getStore().setColumnsPinned(['a'], null);
    const projected = applyCompatMenu(definitions, feature).columns[0];
    expect(projected).not.toHaveProperty('pin');
  });

  it('resolves group drag leaves in current order around the target group', () => {
    const emit = vi.fn();
    const feature = createCompatColumnMenu({
      api,
      liveOptions: () => ({
        columnDefs: [
          { headerName: 'G1', children: [{ colId: 'a' }, { colId: 'b' }] },
          { headerName: 'G2', children: [{ colId: 'c' }, { colId: 'd' }] },
        ], context: {},
      }),
      emit,
      emitOption: vi.fn(),
    }).feature;
    const definitions: GridColumn<CompatRow>[] = [
      { id: 'g1', header: 'G1', columns: [column('a'), column('b')] },
      { id: 'g2', header: 'G2', columns: [column('c'), column('d')] },
    ];
    feature.getStore().applyOrder(['c', 'd', 'b', 'a']);
    emit.mockClear();
    const { props } = applyCompatMenu(definitions, feature);
    (props?.columnReordering as ColumnReorderingOptions | undefined)
      ?.onOrderChange?.(['b', 'a', 'c', 'd'], 'g1', { target: 'g2', side: 'before' });
    expect(feature.getStore().getOrder()).toEqual(['b', 'a', 'c', 'd']);
    expect(emit.mock.calls[0]?.[0]).toBe('columnMoved');
    expect(emit.mock.calls[0]?.[1]).toMatchObject({
      source: 'uiColumnMoved', finished: true, toIndex: 0, column: null,
    });
    const moved = emit.mock.calls[0]?.[1] as { columns: Array<{ getColId(): string }> };
    expect(moved.columns.map(column => column.getColId())).toEqual(['b', 'a']);
  });

  it('locks a projected group for a hidden drag-disabled descendant', () => {
    const feature = createCompatColumnMenu({
      api,
      liveOptions: () => ({
        columnDefs: [{ headerName: 'G', children: [{ colId: 'h', hide: true }, { colId: 'a' }] }],
        context: {},
      }),
      emit: vi.fn(),
      emitOption: vi.fn(),
    }).feature;
    const definitions: GridColumn<CompatRow>[] = [{
      id: 'g', header: 'G',
      columns: [{ ...column('h'), draggable: false }, column('a')],
    }];
    const projected = applyCompatMenu(definitions, feature).columns[0];
    expect(projected?.columns?.map(item => item.id)).toEqual(['a']);
    expect(projected?.draggable).toBe(false);
    const unlocked = applyCompatMenu([{
      id: 'g', header: 'G', columns: [column('h'), column('a')],
    }], feature).columns[0];
    expect(unlocked?.draggable).toBeUndefined();
  });

  it('keeps hidden original-group leaves in UI moves', () => {
    const feature = createCompatColumnMenu({
      api,
      liveOptions: () => ({
        columnDefs: [
          { headerName: 'G1', children: [{ colId: 'h', hide: true }, { colId: 'a' }] },
          { headerName: 'G2', children: [{ colId: 'b' }, { colId: 'c' }] },
        ], context: {},
      }),
      emit: vi.fn(),
      emitOption: vi.fn(),
    }).feature;
    const definitions: GridColumn<CompatRow>[] = [
      { id: 'g1', header: 'G1', columns: [column('h'), column('a')] },
      { id: 'g2', header: 'G2', columns: [column('b'), column('c')] },
    ];
    const projected = applyCompatMenu(definitions, feature);
    (projected.props?.columnReordering as ColumnReorderingOptions).onOrderChange?.(
      [], 'g1', { target: 'g2', side: 'after' },
    );
    expect(feature.getStore().getOrder()).toEqual(['b', 'c', 'h', 'a']);
  });

  it('splits non-contiguous groups into ordered display runs and resolves their drag leaves', () => {
    const feature = createCompatColumnMenu({
      api,
      liveOptions: () => ({
        columnDefs: [
          { headerName: 'G1', children: [{ colId: 'a' }, { colId: 'b' }] },
          { headerName: 'G2', children: [{ colId: 'c' }, { colId: 'd' }] },
        ], context: {},
      }),
      emit: vi.fn(),
      emitOption: vi.fn(),
    }).feature;
    const definitions: GridColumn<CompatRow>[] = [
      { id: 'g1', header: 'G1', columns: [column('a'), column('b')] },
      { id: 'g2', header: 'G2', columns: [column('c'), column('d')] },
    ];
    feature.getStore().applyOrder(['a', 'c', 'b', 'd']);
    const projected = applyCompatMenu(definitions, feature);
    expect(projected.columns.map(group => [group.id, group.columns?.map(child => child.id)]))
      .toEqual([
        ['g1', ['a']], ['g2', ['c']], ['g1__og1', ['b']], ['g2__og1', ['d']],
      ]);
    (projected.props?.columnReordering as ColumnReorderingOptions).onOrderChange?.(
      [], 'g1__og1', { target: 'g1', side: 'after' },
    );
    expect(feature.getStore().visibleOrder()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('projects store width changes back onto the matching column', () => {
    const feature = createCompatColumnMenu({
      api,
      liveOptions: () => ({ columnDefs: [{ colId: 'a', width: 80 }], context: {} }),
      emit: vi.fn(),
      emitOption: vi.fn(),
    }).feature;
    feature.getStore().setColumnWidths([{ key: 'a', newWidth: 222 }], 'ui');
    const { columns } = applyCompatMenu([column('a')], feature);
    expect(columns[0]!.width).toBe(222);
  });
});
