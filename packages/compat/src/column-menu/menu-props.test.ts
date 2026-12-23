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
    (projected.props?.columnReordering as ColumnReorderingOptions).onOrderChange?.(
      [], 'g1__og1', { target: 'g1', side: 'before' },
    );
    expect(feature.getStore().visibleOrder()).toEqual(['a', 'b', 'c', 'd']);
    (projected.props?.columnReordering as ColumnReorderingOptions).onOrderChange?.(
      [], 'g1__og1', { target: 'g2__og1', side: 'after' },
    );
    expect(feature.getStore().visibleOrder()).toEqual(['c', 'd', 'a', 'b']);
  });

  it('finds an external anchor when a fragmented group drop reaches either edge', () => {
    const feature = createCompatColumnMenu({
      api,
      liveOptions: () => ({
        columnDefs: [
          { headerName: 'G1', children: [{ colId: 'a' }, { colId: 'b' }] },
          { headerName: 'G2', children: [{ colId: 'c' }, { colId: 'd' }] },
        ], context: {},
      }),
      emit: vi.fn(), emitOption: vi.fn(),
    }).feature;
    const definitions: GridColumn<CompatRow>[] = [
      { id: 'g1', header: 'G1', columns: [column('a'), column('b')] },
      { id: 'g2', header: 'G2', columns: [column('c'), column('d')] },
    ];
    const reorder = () => (applyCompatMenu(definitions, feature).props?.columnReordering as
      ColumnReorderingOptions | undefined)?.onOrderChange;
    feature.getStore().applyOrder(['a', 'c', 'd', 'b']);
    reorder()?.([], 'g1', { target: 'g1__og1', side: 'before' });
    expect(feature.getStore().getOrder()).toEqual(['c', 'd', 'a', 'b']);
    feature.getStore().applyOrder(['a', 'c', 'd', 'b']);
    reorder()?.([], 'g1__og1', { target: 'g1', side: 'after' });
    expect(feature.getStore().getOrder()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('pins a mixed source before suppressing a move into a partial pinned target', () => {
    const emit = vi.fn();
    const feature = createCompatColumnMenu({
      api,
      liveOptions: () => ({
        columnDefs: [
          { headerName: 'G1', children: [
            { colId: 'a', pinned: 'left' }, { colId: 'b' }, { colId: 'c', pinned: 'left' },
          ] },
          { headerName: 'G2', children: [{ colId: 'd', pinned: 'left' }, { colId: 'e' }] },
        ], context: {},
      }),
      emit, emitOption: vi.fn(),
    }).feature;
    const definitions: GridColumn<CompatRow>[] = [
      { id: 'g1', header: 'G1', columns: [
        { ...column('a'), pin: 'left' }, column('b'), { ...column('c'), pin: 'left' },
      ] },
      { id: 'g2', header: 'G2', columns: [{ ...column('d'), pin: 'left' }, column('e')] },
    ];
    emit.mockClear();
    const { props } = applyCompatMenu(definitions, feature);
    (props?.columnReordering as ColumnReorderingOptions | undefined)
      ?.onOrderChange?.([], 'g1', { target: 'g2', side: 'after' });
    expect(feature.getStore().getPinnedOf('b')).toBe('left');
    expect(feature.getStore().getOrder()).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(emit.mock.calls.map(call => call[0])).toEqual(['columnPinned']);
    expect(emit.mock.calls[0]?.[1]).toMatchObject({ pinned: 'left', source: 'uiColumnDragged' });
  });

  it('moves a fully pinned source after a pinned target with hidden leaves', () => {
    const feature = createCompatColumnMenu({
      api,
      liveOptions: () => ({ columnDefs: [
        { headerName: 'G1', children: [{ colId: 'a', pinned: 'left' }, { colId: 'b', pinned: 'left' }] },
        { headerName: 'G2', children: [{ colId: 'c', pinned: 'left' }, { colId: 'd', pinned: 'left', hide: true }] },
      ], context: {} }),
      emit: vi.fn(), emitOption: vi.fn(),
    }).feature;
    const definitions: GridColumn<CompatRow>[] = [
      { id: 'g1', header: 'G1', columns: [{ ...column('a'), pin: 'left' }, { ...column('b'), pin: 'left' }] },
      { id: 'g2', header: 'G2', columns: [{ ...column('c'), pin: 'left' }, { ...column('d'), pin: 'left' }] },
    ];
    const { props } = applyCompatMenu(definitions, feature);
    (props?.columnReordering as ColumnReorderingOptions | undefined)
      ?.onOrderChange?.([], 'g1', { target: 'g2', side: 'after' });
    expect(feature.getStore().getOrder()).toEqual(['c', 'd', 'a', 'b']);
  });

  it('keeps an after anchor for center leaves in a center-right source', () => {
    const feature = createCompatColumnMenu({
      api,
      liveOptions: () => ({ columnDefs: [
        { headerName: 'G1', children: [{ colId: 'a' }, { colId: 'b', pinned: 'right' }] },
        { headerName: 'G2', children: [{ colId: 'c' }, { colId: 'd' }] },
      ], context: {} }),
      emit: vi.fn(), emitOption: vi.fn(),
    }).feature;
    const definitions: GridColumn<CompatRow>[] = [
      { id: 'g1', header: 'G1', columns: [column('a'), { ...column('b'), pin: 'right' }] },
      { id: 'g2', header: 'G2', columns: [column('c'), column('d')] },
    ];
    const { props } = applyCompatMenu(definitions, feature);
    (props?.columnReordering as ColumnReorderingOptions | undefined)
      ?.onOrderChange?.([], 'g1', { target: 'g2', side: 'after' });
    expect(feature.getStore().getPinnedOf('b')).toBeUndefined();
    expect(feature.getStore().getOrder()).toEqual(['c', 'a', 'b', 'd']);
  });

  it('keeps adjacent same-pin leaves together and splits cross-pin group runs', () => {
    const feature = createCompatColumnMenu({
      api,
      liveOptions: () => ({
        columnDefs: [
          { headerName: 'G1', children: [{ colId: 'a' }, { colId: 'b' }, { colId: 'c' }] },
          { headerName: 'G2', children: [{ colId: 'd' }, { colId: 'e' }] },
        ], context: {},
      }),
      emit: vi.fn(),
      emitOption: vi.fn(),
    }).feature;
    const definitions: GridColumn<CompatRow>[] = [
      { id: 'g1', header: 'G1', columns: [column('a'), column('b'), column('c')] },
      { id: 'g2', header: 'G2', columns: [column('d'), column('e')] },
    ];
    feature.getStore().setColumnsPinned(['b'], 'left');
    const projected = applyCompatMenu(definitions, feature);
    expect(projected.columns.filter(group => group.id.startsWith('g1'))
      .map(group => group.columns?.map(child => child.id)))
      .toEqual([['b'], ['a', 'c']]);
    (projected.props?.columnReordering as ColumnReorderingOptions).onOrderChange?.(
      [], 'g1__og1', { target: 'g2', side: 'after' },
    );
    expect(feature.getStore().getOrder()).toEqual(['d', 'e', 'a', 'b', 'c']);
    expect(feature.getStore().getPinnedOf('b')).toBeUndefined();
  });

  it('uses the complete intact unpinned target when one leaf is hidden', () => {
    const feature = createCompatColumnMenu({
      api,
      liveOptions: () => ({ columnDefs: [
        { headerName: 'G1', children: [{ colId: 'a' }, { colId: 'b' }] }, { headerName: 'G2', children: [{ colId: 'c' }, { colId: 'd', hide: true }] },
      ], context: {} }),
      emit: vi.fn(), emitOption: vi.fn(),
    }).feature;
    const definitions: GridColumn<CompatRow>[] = [
      { id: 'g1', header: 'G1', columns: [column('a'), column('b')] }, { id: 'g2', header: 'G2', columns: [column('c'), column('d')] },
    ];
    const { props } = applyCompatMenu(definitions, feature);
    (props?.columnReordering as ColumnReorderingOptions | undefined)?.onOrderChange?.([], 'g1', { target: 'g2', side: 'after' });
    expect(feature.getStore().getOrder()).toEqual(['c', 'd', 'a', 'b']);
  });

  it('anchors interleaved whole-group moves at the first target leaf', () => {
    const feature = createCompatColumnMenu({
      api,
      liveOptions: () => ({
        columnDefs: [
          { headerName: 'G1', children: [{ colId: 'a' }, { colId: 'b' }] },
          { colId: 'x' },
          { headerName: 'G2', children: [{ colId: 'c' }, { colId: 'd' }] },
        ], context: {},
      }),
      emit: vi.fn(), emitOption: vi.fn(),
    }).feature;
    const definitions: GridColumn<CompatRow>[] = [
      { id: 'g1', header: 'G1', columns: [column('a'), column('b')] },
      column('x'),
      { id: 'g2', header: 'G2', columns: [column('c'), column('d')] },
    ];
    feature.getStore().applyOrder(['a', 'c', 'x', 'b', 'd']);
    const projected = applyCompatMenu(definitions, feature);
    const reorder = () => (projected.props?.columnReordering as ColumnReorderingOptions).onOrderChange;
    reorder()?.([], 'g1__og1', { target: 'x', side: 'before' });
    expect(feature.getStore().getOrder()).toEqual(['c', 'x', 'a', 'b', 'd']);
    reorder()?.([], 'g2__og1', { target: 'g1', side: 'before' });
    expect(feature.getStore().getOrder()).toEqual(['x', 'a', 'c', 'd', 'b']);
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
