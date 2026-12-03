import { fieldKey, localView } from '../query/local-plan';
import type { LocalPlan } from '../query/local-plan';
import type { LocalReply, LocalRequest, LocalValues } from './protocol';

function samePlan(a: LocalPlan, b: LocalPlan): boolean {
  return a.filters.length === b.filters.length && a.sorting.length === b.sorting.length
    && a.filters.every(({ field, values }, index) => {
      const next = b.filters[index]!;
      return fieldKey(field) === fieldKey(next.field) && values.length === next.values.length
        && values.every((value, offset) => Object.is(value, next.values[offset]));
    })
    && a.sorting.every(({ field, desc }, index) => {
      const next = b.sorting[index]!;
      return fieldKey(field) === fieldKey(next.field) && desc === next.desc;
    });
}

export function createLocalView() {
  const columns = new Map<string, LocalValues>();
  let slots: readonly number[] | undefined;
  let cached: { plan: LocalPlan; view: readonly number[] | Uint32Array } | undefined;
  function order(plan: LocalPlan, length: number) {
    const first = plan.sorting[0];
    const numbers = first && columns.get(fieldKey(first.field));
    if (first && plan.sorting.length === 1 && !plan.filters.length && numbers instanceof Float64Array && !numbers.some(Number.isNaN)) {
      const index = new Uint32Array(length);
      for (let slot = 0; slot < length; slot++) index[slot] = slot;
      const direction = first.desc ? -1 : 1;
      return index.sort((a, b) => direction * (numbers[a]! - numbers[b]!));
    }
    slots ??= Array.from({ length }, (_, slot) => slot);
    return localView(slots, plan, field => {
      const values = columns.get(fieldKey(field))!;
      return slot => values[slot];
    });
  }

  return ({ id, length, pagination, plan, columns: received }: LocalRequest): LocalReply => {
    for (const [key, values] of received) columns.set(key, values);
    if (!cached || !samePlan(cached.plan, plan)) cached = { plan, view: order(plan, length) };
    const { page, pageSize } = pagination;
    const from = (page - 1) * pageSize;
    return { id, total: cached.view.length, rows: Array.from(cached.view.slice(from, from + pageSize)) };
  };
}
