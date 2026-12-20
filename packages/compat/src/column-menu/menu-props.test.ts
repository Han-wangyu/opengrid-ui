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

  it('routes external order changes through the store and drops unknown ids', () => {
    const feature = createCompatColumnMenu({
      api,
      liveOptions: () => ({ columnDefs: [{ colId: 'a' }, { colId: 'b' }], context: {} }),
      emit: vi.fn(),
      emitOption: vi.fn(),
    }).feature;
    const { props } = applyCompatMenu([column('a'), column('b')], feature);
    (props?.columnReordering as ColumnReorderingOptions | undefined)?.onOrderChange?.(['b', 'a', 'ghost']);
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

  it('resolves a group drag source to its leaf columns in the moved event', () => {
    const emit = vi.fn();
    const feature = createCompatColumnMenu({
      api,
      liveOptions: () => ({
        columnDefs: [{ headerName: 'G', children: [{ colId: 'a' }, { colId: 'b' }] }], context: {},
      }),
      emit,
      emitOption: vi.fn(),
    }).feature;
    const definitions: GridColumn<CompatRow>[] = [{
      id: 'g', header: 'G', columns: [column('a'), column('b')],
    }];
    const { props } = applyCompatMenu(definitions, feature);
    (props?.columnReordering as ColumnReorderingOptions | undefined)?.onOrderChange?.(['b', 'a'], 'g');
    expect(feature.getStore().visibleOrder()).toEqual(['b', 'a']);
    expect(emit.mock.calls[0]?.[0]).toBe('columnMoved');
    expect(emit.mock.calls[0]?.[1]).toMatchObject({
      source: 'uiColumnMoved', finished: true, toIndex: 1,
    });
    const moved = emit.mock.calls[0]?.[1] as { columns: Array<{ getColId(): string }> };
    expect(moved.columns.map(column => column.getColId())).toEqual(['a', 'b']);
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
