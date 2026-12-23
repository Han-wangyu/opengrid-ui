import { describe, expect, it, vi } from 'vitest';
import type { ColumnReorderingOptions, GridColumn } from '@opengrid-ui/core';
import { projectStateToColumns } from '@opengrid-ui/core/column-menu';
import type { CompatColDef, CompatRow } from '../types';
import { toGridColumns } from '../options/columns';
import { createCompatColumnMenu } from './create-feature';
import { applyCompatMenu } from './menu-props';
import type { CompatGridApi } from '../types';

const api = { getGridId: () => 'grid-1' } as CompatGridApi;

function harness(columnDefs: CompatColDef[]) {
  const emit = vi.fn();
  const feature = createCompatColumnMenu({
    api,
    liveOptions: () => ({ columnDefs, context: {} }),
    emit,
    emitOption: vi.fn(),
  }).feature;
  const definitions = toGridColumns(columnDefs);
  const project = () => applyCompatMenu(definitions, feature);
  const group = (header: string): GridColumn<CompatRow> =>
    definitions.find(column => column.header === header)!;
  const reorder = (sourceId: string, targetId: string, at?: number): void => {
    const { props } = project();
    (props?.columnReordering as ColumnReorderingOptions | undefined)
      ?.onOrderChange?.([], sourceId, { target: targetId, side: 'after', ...(at === undefined ? {} : { at }) });
  };
  return { emit, feature, definitions, project, group, reorder };
}

describe('mixed-pin lockPinned UI drags', () => {
  it('leaves a locked right leaf pinned and out of a center move', () => {
    const h = harness([
      { headerName: 'M', children: [
        { colId: 'm1' }, { colId: 'm2', pinned: 'right', lockPinned: true },
      ] },
      { headerName: 'G2', children: [{ colId: 'c' }, { colId: 'd' }] },
    ]);
    h.reorder(h.group('M').id, h.group('G2').id);
    const store = h.feature.getStore();
    expect(store.getPinnedOf('m2')).toBe('right');
    expect(store.getOrder()).toEqual(['m2', 'c', 'd', 'm1']);
    expect(h.emit.mock.calls.some(call => call[0] === 'columnPinned')).toBe(false);
  });

  it('still unpins and moves unlocked siblings in a three-pane source', () => {
    const h = harness([
      { headerName: 'M', children: [
        { colId: 'm1', pinned: 'left', lockPinned: true },
        { colId: 'm2' },
        { colId: 'm3', pinned: 'right' },
      ] },
      { headerName: 'G2', children: [{ colId: 'c' }, { colId: 'd' }, { colId: 'e' }] },
    ]);
    h.reorder(h.group('M').id, h.group('G2').id, 400);
    const store = h.feature.getStore();
    expect(store.getPinnedOf('m1')).toBe('left');
    expect(store.getPinnedOf('m3')).toBeUndefined();
    expect(store.getOrder()).toEqual(['m1', 'c', 'd', 'e', 'm2', 'm3']);
    const pins = h.emit.mock.calls.filter(call => call[0] === 'columnPinned');
    expect(pins).toHaveLength(1);
    expect(pins[0]?.[1]).toMatchObject({ source: 'uiColumnDragged', columns: [expect.objectContaining({ colId: 'm3' })] });
  });

  it('does not lock the center fragment for a locked sibling in the left lane', () => {
    const h = harness([
      { headerName: 'G1', children: [
        { colId: 'a', pinned: 'left', suppressMovable: true, lockPinned: true },
        { colId: 'b' },
      ] },
      { headerName: 'G2', children: [{ colId: 'c' }, { colId: 'd' }] },
    ]);
    const runs = h.project().columns.filter(column => column.header === 'G1');
    expect(runs.map(run => run.draggable)).toEqual([false, undefined]);
    h.reorder(runs[1]!.id, h.group('G2').id);
    const store = h.feature.getStore();
    expect(store.getPinnedOf('a')).toBe('left');
    expect(store.getOrder()).toEqual(['a', 'c', 'd', 'b']);
    expect(h.emit.mock.calls.some(call => call[0] === 'columnPinned')).toBe(false);
  });

  it('retains the conservative projection lock without seed metadata', () => {
    const definitions = toGridColumns([
      { headerName: 'G1', children: [
        { colId: 'a', pinned: 'left', suppressMovable: true }, { colId: 'b' },
      ] },
    ]);
    const projected = projectStateToColumns(definitions, {
      visibleOrder: () => ['a', 'b'],
      getHidden: () => new Set(),
      getPinnedOf: id => id === 'a' ? 'left' : undefined,
      getWidths: () => ({}),
    });
    const center = projected.find(column => column.columns?.some(leaf => leaf.id === 'b'));
    expect(center?.draggable).toBe(false);
  });
});
