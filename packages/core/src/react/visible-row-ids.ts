import { useLayoutEffect, useRef } from 'react';
import type { Key } from 'react';
import type { RowWindow } from '../engine/geometry';
import type { GridRow, GridRowSource } from './types';

export function useVisibleRowIds<T>(
  report: ((ids: readonly Key[]) => void) | undefined,
  source: GridRowSource<T> | undefined,
  window: RowWindow | undefined,
  loaded: { start: number; rows: readonly (GridRow<T> | undefined)[] },
  nodes: readonly { detail: boolean }[] | undefined,
) {
  const previous = useRef<{ source: GridRowSource<T> | undefined; ids: readonly Key[] }>();
  useLayoutEffect(() => {
    if (!report || !window) {
      previous.current = undefined;
      return;
    }
    const ids: Key[] = [];
    const end = Math.min(window.end, loaded.start + loaded.rows.length);
    for (let index = Math.max(window.start, loaded.start); index < end; index++) {
      const row = loaded.rows[index - loaded.start];
      if (row && !nodes?.[index]?.detail) ids.push(row.id);
    }
    const last = previous.current;
    if (last && last.source === source && last.ids.length === ids.length && ids.every((id, index) => id === last.ids[index])) return;
    previous.current = { source, ids };
    report(ids);
  });
}
