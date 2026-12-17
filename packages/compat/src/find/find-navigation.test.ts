import { describe, expect, it, vi } from 'vitest';
import {
  findAcrossContainers,
  goToMatch,
  resetActiveMatch,
  type NavigationContext,
} from './find-navigation';
import { createContainers } from './find-match';
import type { CompatFindMatch } from './find-types';
import type { CompatRow } from '../types';

interface Row extends CompatRow {
  id: string;
  a?: string;
  b?: string;
}

describe('pure navigation ports on hand-built contexts', () => {
  function ctxWith(rows: Array<[Row, Array<[string, number]>]>) {
    const containers = createContainers<Row>();
    const setActive = vi.fn();
    for (const [row, entries] of rows) {
      containers.center.nodes.push(row);
      containers.center.matches.set(row, entries);
      containers.center.numMatches += entries.reduce((sum, [, count]) => sum + count, 0);
    }
    const ctx: NavigationContext<Row> = {
      containers,
      totalMatches: containers.center.numMatches,
      activeMatch: undefined,
      tokenFor: (colId) => ({ colId }),
      rowIndexOf: () => 0,
      setActive,
    };
    return { ctx, setActive };
  }

  const match = (data: Row, colId = 'a', numInMatch = 1): CompatFindMatch<Row> => ({
    node: { data, rowIndex: 0, rowPinned: null },
    column: { colId },
    numInMatch,
    numOverall: 1,
  });

  it('falls back to edge traversal when the active row vanished from the container', () => {
    const row: Row = { id: '1', a: 'x' };
    const { ctx, setActive } = ctxWith([[row, [['a', 1]]]]);
    ctx.activeMatch = match({ id: 'gone' });
    findAcrossContainers(ctx, false, [null], 1, 1);
    expect(setActive).toHaveBeenCalledOnce();
    expect(setActive.mock.calls[0]?.[0]?.node.data).toBe(row);
  });

  it('goToMatch exhausts every container silently for an out-of-range match', () => {
    const { ctx, setActive } = ctxWith([[{ id: '1', a: 'x' }, [['a', 1]]]]);
    goToMatch(ctx, 99);
    expect(setActive).not.toHaveBeenCalled();
  });

  it('resetActiveMatch restores a surviving match and offsets its overall number', () => {
    const first: Row = { id: '1', a: 'x' };
    const second: Row = { id: '2', a: 'xx' };
    const { ctx } = ctxWith([[first, [['a', 1]]], [second, [['a', 2]]]]);
    const restored = resetActiveMatch(ctx, match(second, 'a', 2));
    expect(restored).toMatchObject({ numInMatch: 2, numOverall: 3 });
  });

  it('resetActiveMatch returns undefined for a stale row, a missing column or a shrunk cell', () => {
    const row: Row = { id: '1', a: 'x' };
    const { ctx } = ctxWith([[row, [['a', 1]]]]);
    expect(resetActiveMatch(ctx, match({ id: 'gone' }))).toBeUndefined();
    const columnless = match(row);
    columnless.column = null;
    expect(resetActiveMatch(ctx, columnless)).toBeUndefined();
    expect(resetActiveMatch(ctx, match(row, 'a', 2))).toBeUndefined();
  });

  // Defensive-invariant coverage only. countContainerMatches always pushes a
  // row into nodes together with a non-empty matches entry, so an engine-built
  // container can never hold a node without entries. The hand-built context
  // below deliberately breaks that invariant to exercise the port's
  // `if (!entries) continue` guard; it does not assert reachable behavior.
  it('resetActiveMatch tolerates a node without match entries (unreachable engine invariant)', () => {
    const target: Row = { id: '2', a: 'x' };
    const { ctx } = ctxWith([]);
    const ghost: Row = { id: '1' };
    ctx.containers.center.nodes = [ghost, target];
    ctx.containers.center.matches.set(target, [['a', 1]]);
    ctx.containers.center.numMatches = 1;
    expect(resetActiveMatch(ctx, match(target))).toMatchObject({ numOverall: 1 });
  });
});
