// Pure pin-zone ordering helpers shared by the state store and menu assembly.
// Move tokens never cross a zone boundary: the host menu disables both move
// items for a zone's single or edge column, so every calculation is scoped to
// the visible columns sharing the requested column's pin side.
export interface OgZoneOrderReader {
  visibleOrder(): string[];
  getPinnedOf(id: string): 'left' | 'right' | undefined;
}

export function displayedOrder(reader: OgZoneOrderReader): string[] {
  const visible = reader.visibleOrder();
  return (['left', undefined, 'right'] as const)
    .flatMap(pin => visible.filter(id => reader.getPinnedOf(id) === pin));
}

export function zoneVisibleOrder(reader: OgZoneOrderReader, id: string): string[] {
  const zone = reader.getPinnedOf(id) ?? null;
  return reader.visibleOrder()
    .filter(col => (reader.getPinnedOf(col) ?? null) === zone);
}

export function zoneEdges(
  reader: OgZoneOrderReader,
  id: string,
): { isFirst: boolean; isLast: boolean } {
  const zone = zoneVisibleOrder(reader, id);
  return {
    isFirst: zone[0] === id,
    isLast: zone[zone.length - 1] === id,
  };
}

interface OgNeighborSwap {
  target: string;
  to: number;
}

// Resolves the neighbor swap for a menu-token move, or null when the column
// already sits on the zone edge in the requested direction.
export function neighborSwap(
  reader: OgZoneOrderReader,
  id: string,
  direction: -1 | 1,
): OgNeighborSwap | null {
  const zone = zoneVisibleOrder(reader, id);
  const from = zone.indexOf(id);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= zone.length) return null;
  return { target: zone[to]!, to };
}
