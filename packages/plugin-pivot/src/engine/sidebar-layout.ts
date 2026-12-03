import { measureId } from './pivot';
import type { Aggregate, PivotMeasure } from './aggregate';

export interface PivotField {
  id: string;
  label: string;
  numeric?: boolean;
}

export interface PivotLayout {
  rows: readonly string[];
  columns: readonly string[];
  measures: readonly PivotMeasure[];
}

export interface PivotColumnState {
  order?: readonly string[];
  hidden?: readonly string[];
}

type Zone = keyof PivotLayout;
export type PivotDrag = { zone: 'fields'; id: string } | { zone: Zone; id: string; index: number };

export const aggregates: readonly Aggregate[] = ['sum', 'avg', 'min', 'max', 'count', 'first', 'last'];

export function orderedSidebarColumns<T extends { id: string }>(columns: readonly T[], order: readonly string[] = []) {
  const rank = new Map(order.map((id, index) => [id, index]));
  return [...columns].sort((a, b) => (rank.get(a.id) ?? order.length) - (rank.get(b.id) ?? order.length));
}

export function visiblePivotColumns<T extends { id: string }>(columns: readonly T[], state: PivotColumnState): T[] {
  const hidden = new Set(state.hidden);
  return orderedSidebarColumns(columns, state.order).filter(column => !hidden.has(column.id));
}

function insert<T>(items: readonly T[], item: T, index: number) {
  const copy = [...items];
  copy.splice(index, 0, item);
  return copy;
}

function omit<T>(items: readonly T[], index: number) {
  return items.filter((_, slot) => slot !== index);
}

export function moveSidebarItem<T>(items: readonly T[], from: number, edge: number): readonly T[] {
  const item = items[from];
  const to = edge - Number(from < edge);
  if (item === undefined || from === to) return items;
  return insert(omit(items, from), item, to);
}

function newMeasure(layout: PivotLayout, id: string, numeric: boolean): PivotMeasure | undefined {
  const used = new Set(layout.measures.map(measureId));
  const choices = numeric ? aggregates : ['count', 'first', 'last'] as const;
  const aggregate = choices.find(kind => !used.has(measureId({ columnId: id, aggregate: kind })));
  return aggregate && { columnId: id, aggregate };
}

export function dropPivotField(
  layout: PivotLayout, from: PivotDrag, zone: Zone, edge: number, numeric: boolean,
): PivotLayout {
  if (from.zone === zone) {
    if (zone === 'measures') {
      if (layout.measures[from.index]?.columnId !== from.id) return layout;
      const measures = moveSidebarItem(layout.measures, from.index, edge);
      return measures === layout.measures ? layout : { ...layout, measures };
    }
    if (layout[zone][from.index] !== from.id) return layout;
    const next = moveSidebarItem(layout[zone], from.index, edge);
    return next === layout[zone] ? layout : { ...layout, [zone]: next };
  }

  const id = from.id;
  let next = layout;
  if (zone === 'measures') {
    const measure = newMeasure(layout, id, numeric);
    if (!measure) return layout;
    next = { ...layout, measures: insert(layout.measures, measure, edge) };
  } else {
    if (layout[zone].includes(id)) return layout;
    next = { ...layout, [zone]: insert(layout[zone], id, edge) };
  }
  if (from.zone === 'fields') return next;
  if (from.zone === 'measures') {
    return layout.measures[from.index]?.columnId === id ? { ...next, measures: omit(next.measures, from.index) } : layout;
  }
  return layout[from.zone][from.index] === id ? { ...next, [from.zone]: omit(next[from.zone], from.index) } : layout;
}
