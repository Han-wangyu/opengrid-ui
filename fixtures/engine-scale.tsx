import React, { useEffect, useRef, useState } from 'react';
import { computedSource, createWorkerEngine, Grid } from '@opengrid-ui/core';
import type { ComputedRow, GridColumn, GridRowSource } from '@opengrid-ui/core';
import type { ComputeView } from '@opengrid-ui/core/engine';

const ordering = [{ id: 'score' }];
const columns: GridColumn<ComputedRow>[] = [
  { id: 'score', header: 'Score', width: 180, value: row => row.score },
  { id: 'bucket', header: 'Bucket', width: 120, value: row => row.bucket },
];

function numericDataset(length: number) {
  const score = new Int32Array(length);
  const bucket = new Int32Array(length);
  for (let slot = 0; slot < length; slot++) {
    const value = (slot * 104_729 + 37) % length;
    score[slot] = value;
    bucket[slot] = value % 100;
  }
  return { length, schemaVersion: 1, columns: { score, bucket } };
}

export function EngineScaleFixture({ volume, wasm }: { volume: number; wasm: boolean }) {
  const active = useRef<ReturnType<typeof createWorkerEngine> | undefined>(undefined);
  const [source, setSource] = useState<GridRowSource<ComputedRow>>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const createWorker = () => new Worker(new URL('./wasm-worker.ts', import.meta.url), { type: 'module' });
    const engine = createWorkerEngine({ transferDataset: true, ...(wasm && { createWorker }) });
    active.current = engine;
    void (async () => {
      await engine.reset(numericDataset(volume));
      const view = await engine.view('scores', {});
      if (active.current === engine) setSource(computedSource(engine, view));
    })().catch(reason => { if (active.current === engine) setError(String(reason)); });
    return () => {
      active.current = undefined;
      engine.dispose();
    };
  }, [volume, wasm]);

  async function project(options: ComputeView) {
    const engine = active.current;
    if (!engine) return;
    setPending(true);
    try {
      const view = await engine.view('scores', options);
      if (active.current === engine) setSource(computedSource(engine, view));
    } catch (reason) {
      if (active.current === engine) setError(String(reason));
    } finally {
      if (active.current === engine) setPending(false);
    }
  }

  return <>
    <button type="button" data-engine-action="ascending" disabled={!source || pending} onClick={() => { void project({ sort: ordering }); }}>Sort scores</button>
    <button type="button" data-engine-action="filtered" disabled={!source || pending} onClick={() => {
      void project({ sort: ordering, filters: [{ id: 'bucket', values: [23, 73] }] });
    }}>Filter scores</button>
    <button type="button" data-engine-action="descending" disabled={!source || pending} onClick={() => {
      void project({ sort: [{ id: 'score', desc: true }] });
    }}>Sort descending</button>
    <Grid {...(source && { source })} getRowId={(_, index) => index} columns={columns} label="Numeric scores" height={280} />
    {error && <p role="alert">{error}</p>}
  </>;
}
