interface OgOrderMove {
  order: string[];
  toIndex: unknown;
}

export function planColumnsMove(
  order: readonly string[],
  ids: readonly string[],
  toIndex: unknown,
): OgOrderMove | null {
  if (!ids.length) return null;
  const numeric = +(toIndex as number);
  if (numeric === Number.POSITIVE_INFINITY) return null;
  const remaining = order.filter(id => !ids.includes(id));
  if (numeric < 0 || Number.isNaN(numeric) || numeric === Number.NEGATIVE_INFINITY) {
    for (const id of [...ids].reverse()) remaining.splice(toIndex as number, 0, id);
    return { order: remaining, toIndex };
  }
  const requested = Math.trunc(numeric);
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
  if (typeof from === 'symbol') return null;
  const numeric = Number(from);
  if (!Number.isInteger(numeric) || numeric < 0 || numeric >= order.length) return null;
  const id = order[from as number];
  if (id === undefined) return null;
  const plan = planColumnsMove(order, [id], to);
  return plan ? { ...plan, id } : null;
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
