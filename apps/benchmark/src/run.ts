import { useCallback, useEffect, useRef, useState } from 'react';
import { computedSource, createDefaultEngine, createRecoveringWorkerEngine, createWorkerEngine, patchCommit } from '@opengrid-ui/core';
import type { ComputedRow, ComputeEngine, GridRowSource, PatchCommit, RecoveringEngine, SortColumn } from '@opengrid-ui/core';
import { makeDataset } from './dataset';

interface BenchmarkState {
  ingestionMs?: number;
  paintMs?: number;
  sortMs?: number;
}

declare global {
  interface Window { __opengridBenchmark?: BenchmarkState }
}

export function useBenchmark(length: number, count: number, editable: boolean, wasm: boolean, reference = true) {
  const [commit, setCommit] = useState<PatchCommit>();
  const recoverable = useRef<RecoveringEngine | undefined>(undefined);
  const sortingRef = useRef<readonly SortColumn[]>([]);
  const revision = useRef(0);
  const [source, setSource] = useState<GridRowSource<ComputedRow>>();
  const [sorting, setSorting] = useState<readonly SortColumn[]>([]);
  const [error, setError] = useState('');
  const [timing, setTiming] = useState<BenchmarkState>({});
  const measured = useRef<BenchmarkState>({});
  const scope = useRef<HTMLDivElement>(null);
  const engine = useRef<ComputeEngine | undefined>(undefined);
  const sortSequence = useRef(0);
  const awaiting = useRef<{ time: number; kind: 'paintMs' | 'sortMs' } | undefined>(undefined);

  const clock = useCallback((point: BenchmarkState) => {
    const next = { ...measured.current, ...point };
    measured.current = next;
    if (reference) window.__opengridBenchmark = next;
    setTiming(next);
  }, [reference]);

  useEffect(() => {
    measured.current = {};
    if (reference) window.__opengridBenchmark = {};
    const createWorker = () => new Worker(new URL('./wasm-worker.ts', import.meta.url), { type: 'module' });
    recoverable.current = editable ? createRecoveringWorkerEngine(wasm ? { createWorker } : {}) : undefined;
    const active = recoverable.current ?? (wasm ? createWorkerEngine({ createWorker, transferDataset: true }) : createDefaultEngine(length));
    revision.current = 0;
    engine.current = active;
    let live = true;
    const started = performance.now();
    void (async () => {
      await active.reset(makeDataset(length, count));
      const view = await active.view('default', {});
      if (!live) return;
      clock({ ingestionMs: performance.now() - started });
      if (reference) performance.mark('og-data-ready');
      awaiting.current = { time: performance.now(), kind: 'paintMs' };
      setSource(computedSource(active, view));
      if (editable) setCommit(() => patchCommit(active, {
        schemaVersion: 1, revision: () => revision.current,
        async change(ack) {
          revision.current = ack.revision;
          const next = await active.view('default', { sort: sortingRef.current });
          if (live) setSource(computedSource(active, next));
        },
      }));
    })().catch(reason => { if (live) setError(String(reason)); });
    return () => {
      live = false;
      sortSequence.current++;
      engine.current = undefined;
      active.dispose();
    };
  }, [length, count, clock, editable, wasm, reference]);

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
        if (reference && pending.kind === 'paintMs') performance.mark('og-first-viewport');
        clock({ [pending.kind]: performance.now() - pending.time });
      });
    }
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    record();
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [source, clock, reference]);

  async function sort(next: readonly SortColumn[]) {
    const active = engine.current;
    if (!active) return;
    const sequence = ++sortSequence.current;
    const time = performance.now();
    setSorting(next);
    sortingRef.current = next;
    try {
      const view = await active.view('default', { sort: next });
      if (sequence !== sortSequence.current) return;
      awaiting.current = { time, kind: 'sortMs' };
      setSource(computedSource(active, view));
    } catch (reason) {
      if (sequence === sortSequence.current) setError(String(reason));
    }
  }

  async function restart() {
    const active = recoverable.current;
    if (!active) return;
    try {
      await active.restart();
      const view = await active.view('default', { sort: sortingRef.current });
      setSource(computedSource(active, view));
    } catch (reason) { setError(String(reason)); }
  }
  return { scope, source, timing, error, sorting, sort, setError, commit, restart };
}
