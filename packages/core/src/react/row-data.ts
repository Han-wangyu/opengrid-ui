import { useEffect, useMemo, useState } from 'react';
import type { RowWindow } from '../engine/geometry';
import type { GridProps, GridRow, GridRowSource } from './types';

interface Chunk<T> {
  source: GridRowSource<T>;
  key: string;
  start: number;
  rows: readonly GridRow<T>[];
}

const READ_BLOCK = 128;

export function useRows<T>(props: GridProps<T>, window: RowWindow, ids: readonly string[]) {
  const { source, rows, getRowId, onViewportError } = props;
  const columnKey = JSON.stringify(ids);
  // Retain the same column reference across vertical scroll events.
  const columns = useMemo(() => JSON.parse(columnKey) as string[], [columnKey]);
  const middle = (window.start + window.end) / 2;
  const blockStart = Math.max(0, Math.floor(middle / READ_BLOCK) * READ_BLOCK - READ_BLOCK);
  const start = Math.min(window.start, blockStart);
  const end = Math.min(source?.length ?? 0, Math.max(window.end, blockStart + READ_BLOCK * 3));
  const [chunk, setChunk] = useState<Chunk<T>>();
  useEffect(() => {
    if (!source || end <= start) return;
    let current = true;
    void source.read(start, end, columns).then(next => {
      if (current) setChunk({ source, key: columnKey, start, rows: next });
    }, error => {
      if (current) onViewportError?.(error);
    });
    return () => { current = false; };
  }, [source, start, end, columns, columnKey, onViewportError]);

  if (source) {
    if (chunk?.source !== source || chunk.key !== columnKey) return { start: window.start, rows: [] };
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
