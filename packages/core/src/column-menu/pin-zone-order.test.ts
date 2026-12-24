import { describe, expect, it } from 'vitest';
import { displayedOrder, neighborSwap, zoneEdges, zoneVisibleOrder, type OgZoneOrderReader } from './pin-zone-order';

function reader(order: string[], pins: Record<string, 'left' | 'right' | undefined>): OgZoneOrderReader {
  return {
    visibleOrder: () => order,
    getPinnedOf: id => pins[id],
  };
}

const mixed = reader(['l1', 'c1', 'l2', 'c2', 'r1'], {
  l1: 'left', l2: 'left', r1: 'right',
});

describe('pin-zone ordering', () => {
  it('scopes visible order and edge flags to the column pin zone', () => {
    expect(displayedOrder(mixed)).toEqual(['l1', 'l2', 'c1', 'c2', 'r1']);
    expect(zoneVisibleOrder(mixed, 'l1')).toEqual(['l1', 'l2']);
    expect(zoneVisibleOrder(mixed, 'c1')).toEqual(['c1', 'c2']);
    expect(zoneVisibleOrder(mixed, 'r1')).toEqual(['r1']);
    expect(zoneEdges(mixed, 'l1')).toEqual({ isFirst: true, isLast: false });
    expect(zoneEdges(mixed, 'l2')).toEqual({ isFirst: false, isLast: true });
    expect(zoneEdges(mixed, 'r1')).toEqual({ isFirst: true, isLast: true });
  });

  it('resolves only neighbors inside the same zone', () => {
    expect(neighborSwap(mixed, 'l1', 1)).toEqual({ target: 'l2', to: 1 });
    expect(neighborSwap(mixed, 'l2', 1)).toBeNull();
    expect(neighborSwap(mixed, 'l2', -1)).toEqual({ target: 'l1', to: 0 });
    expect(neighborSwap(mixed, 'c2', 1)).toBeNull();
    expect(neighborSwap(mixed, 'missing', 1)).toBeNull();
  });
});
