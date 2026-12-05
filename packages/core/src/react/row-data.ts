import { useEffect, useMemo, useState } from 'react';
import type { RowWindow } from '../engine/geometry';
import { isSupersededView } from '../engine/view-error';
import type { GridProps, GridRow, GridRowSource } from './types';

interface Chunk<T> {
  source: GridRowSource<T>;
  key: string;
  start: number;
  rows: readonly (GridRow<T> | undefined)[];
}

const READ_BLOCK = 128;

export function useRows<T>(props: GridProps<T>, window: RowWindow, ids: readonly string[]): {
  start: number; rows: readonly (GridRow<T> | undefined)[];
} {
  const { source, rows, getRowId, onViewportError } = props;
  const columnKey = JSON.stringify(ids);
  // Retain the same column reference across vertical scroll events.
  const columns = useMemo(() => JSON.parse(columnKey) as string[], [columnKey]);
  const middle = (window.start + window.end) / 2;
  const blockStart = Math.max(0, Math.floor(middle / READ_BLOCK) * READ_BLOCK - READ_BLOCK);
  const start = source?.tree ? window.start : Math.min(window.start, blockStart);
  const end = source?.tree ? window.end : Math.min(source?.length ?? 0, Math.max(window.end, blockStart + READ_BLOCK * 3));
  const [chunk, setChunk] = useState<Chunk<T>>();
  useEffect(() => {
    if (!source || end <= start) return;
    const controller = new AbortController();
    const { signal } = controller;
    const request = source.tree?.read(start, end, columns, signal) ?? source.read(start, end, columns, signal);
    void request.then(next => {
      if (!signal.aborted) setChunk({ source, key: columnKey, start, rows: next });
    }, error => {
      if (!signal.aborted && !isSupersededView(error)) onViewportError?.(error);
    });
    return () => controller.abort();
  }, [source, start, end, columns, columnKey, onViewportError]);

  if (source) {
    const available = chunk?.source === source && chunk.key === columnKey;
    if (source.tree && (!available || chunk.start !== start || chunk.start + chunk.rows.length !== end)) {
      return { start, rows: source.tree.peek(start, end, columns) };
    }
    if (!available) return { start: window.start, rows: [] };
    const from = Math.max(window.start, chunk.start);
    const to = Math.min(window.end, chunk.start + chunk.rows.length);
    return { start: from, rows: chunk.rows.slice(from - chunk.start, Math.max(from, to) - chunk.start) };
  }
  return {
    start: window.start,
    rows: (rows ?? []).slice(window.start, window.end).map((value, offset) => ({
      id: getRowId(value, offset + window.start), value,
    })),
  };
}
