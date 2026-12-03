import { useCallback, useEffect, useRef, useState } from 'react';
import { computedSource, createDefaultEngine } from '@opengrid-ui/core';
import type { ComputedRow, ComputeEngine, GridRowSource, SortColumn } from '@opengrid-ui/core';
import { makeDataset } from './dataset';

interface BenchmarkState {
  ingestionMs?: number;
  paintMs?: number;
  sortMs?: number;
}

declare global {
  interface Window { __opengridBenchmark?: BenchmarkState }
}

export function useBenchmark(length: number, count: number) {
  const [source, setSource] = useState<GridRowSource<ComputedRow>>();
  const [sorting, setSorting] = useState<readonly SortColumn[]>([]);
  const [error, setError] = useState('');
  const [timing, setTiming] = useState<BenchmarkState>({});
  const scope = useRef<HTMLDivElement>(null);
  const engine = useRef<ComputeEngine | undefined>(undefined);
  const sortSequence = useRef(0);
  const awaiting = useRef<{ time: number; kind: 'paintMs' | 'sortMs' } | undefined>(undefined);

  const clock = useCallback((point: BenchmarkState) => {
    window.__opengridBenchmark = { ...window.__opengridBenchmark, ...point };
    setTiming(window.__opengridBenchmark);
  }, []);

  useEffect(() => {
    window.__opengridBenchmark = {};
    const active = createDefaultEngine(length);
    engine.current = active;
    let live = true;
    const started = performance.now();
    void (async () => {
      await active.reset(makeDataset(length, count));
      const view = await active.view('default', {});
      if (!live) return;
      clock({ ingestionMs: performance.now() - started });
      performance.mark('og-data-ready');
      awaiting.current = { time: performance.now(), kind: 'paintMs' };
      setSource(computedSource(active, view));
    })().catch(reason => { if (live) setError(String(reason)); });
    return () => {
      live = false;
      sortSequence.current++;
      engine.current = undefined;
      active.dispose();
    };
  }, [length, count, clock]);

  useEffect(() => {
    const root = scope.current;
    if (!root || !source) return;
    const observer = new MutationObserver(record);
    let frame = 0;
    function record() {
      const pending = awaiting.current;
      if (!pending || !root?.querySelector('[data-og-row-index] [data-og-col-id="sequence"]')) return;
      awaiting.current = undefined;
      frame = requestAnimationFrame(() => {
        if (pending.kind === 'paintMs') performance.mark('og-first-viewport');
        clock({ [pending.kind]: performance.now() - pending.time });
      });
    }
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    record();
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [source, clock]);

  async function sort(next: readonly SortColumn[]) {
    const active = engine.current;
    if (!active) return;
    const sequence = ++sortSequence.current;
    const time = performance.now();
    setSorting(next);
    try {
      const view = await active.view('default', { sort: next });
      if (sequence !== sortSequence.current) return;
      awaiting.current = { time, kind: 'sortMs' };
      setSource(computedSource(active, view));
    } catch (reason) {
      if (sequence === sortSequence.current) setError(String(reason));
    }
  }

  return { scope, source, timing, error, sorting, sort, setError };
}
