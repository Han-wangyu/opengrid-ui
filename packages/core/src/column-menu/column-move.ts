interface OgOrderMove {
  order: string[];
  toIndex: number;
}

export function planColumnsMove(
  order: readonly string[],
  ids: readonly string[],
  toIndex: number,
): OgOrderMove | null {
  if (!ids.length || typeof toIndex !== 'number' || toIndex === Number.POSITIVE_INFINITY) return null;
  const remaining = order.filter(id => !ids.includes(id));
  if (toIndex < 0 || Number.isNaN(toIndex) || toIndex === Number.NEGATIVE_INFINITY) {
    for (const id of [...ids].reverse()) remaining.splice(toIndex, 0, id);
    return { order: remaining, toIndex };
  }
  const requested = Math.trunc(toIndex);
  if (requested > remaining.length) return null;
  const index = Math.max(0, Math.min(requested, remaining.length));
  return {
    order: [...remaining.slice(0, index), ...ids, ...remaining.slice(index)],
    toIndex,
  };
}

export function planIndexMove(
  order: readonly string[],
  from: unknown,
  to: unknown,
): (OgOrderMove & { id: string }) | null {
  if (typeof from !== 'number' || typeof to !== 'number'
    || !Number.isInteger(from) || !Number.isInteger(to)) return null;
  if (from < 0 || from >= order.length || to < 0 || to >= order.length) return null;
  const next = [...order];
  const [id] = next.splice(from, 1);
  next.splice(to, 0, id!);
  return { order: next, toIndex: to, id: id! };
}

export function planNeighborMove(
  order: readonly string[],
  id: string,
  target: string,
  direction: -1 | 1,
): OgOrderMove {
  const next = order.filter(column => column !== id);
  const targetIndex = next.indexOf(target);
  next.splice(targetIndex + (direction > 0 ? 1 : 0), 0, id);
  return { order: next, toIndex: next.indexOf(id) };
}
