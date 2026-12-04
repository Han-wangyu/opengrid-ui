import { createWorkerEngine, WorkerTransportError } from './client';
import type { WorkerEngineOptions } from './client';
import type { ComputeEngine, ComputeView, Dataset, EditBatch, ViewportRange } from '../engine/protocol';

export interface RecoveringWorkerOptions extends Omit<WorkerEngineOptions, 'transferDataset' | 'initialEpoch'> {
  onRestart?(): void;
}

export interface RecoveringEngine extends ComputeEngine {
  restart(): Promise<void>;
}

function copyRange({ rowRange: [start, end], columnIds }: ViewportRange): ViewportRange {
  return { rowRange: [start, end], columnIds: columnIds.slice() };
}

export function createRecoveringWorkerEngine(options: RecoveringWorkerOptions = {}): RecoveringEngine {
  let worker = createWorkerEngine(options);
  let checkpoint: Dataset | undefined;
  const confirmed: EditBatch[] = [];
  const confirmedIds = new Set<string>();
  const views = new Map<string, ComputeView>();
  let tail: Promise<unknown> = Promise.resolve();
  let disposed = false;
  let epoch = 0;

  function clearCheckpoint() {
    checkpoint = undefined;
    confirmed.length = 0;
    confirmedIds.clear();
    views.clear();
  }

  async function restore() {
    worker.dispose();
    worker = createWorkerEngine({ ...options, initialEpoch: ++epoch });
    if (checkpoint) {
      await worker.reset(checkpoint);
      for (const batch of confirmed) await worker.edit(batch);
      for (const [id, view] of views) await worker.view(id, view);
    }
    options.onRestart?.();
  }

  function enqueue<T>(task: (engine: typeof worker) => Promise<T>, retry = true) {
    const pending = tail.then(async () => {
      if (disposed) throw new Error('Compute engine disposed');
      try { return await task(worker); }
      catch (error) {
        if (!retry || disposed || !(error instanceof WorkerTransportError)) throw error;
        await restore();
        return task(worker);
      }
    });
    tail = pending.catch(() => {});
    return pending;
  }

  return {
    async reset(input) {
      const dataset: Dataset = {
        ...input,
        columns: Object.fromEntries(Object.entries(input.columns).map(([id, cells]) => [id, cells.slice()])),
        ...(input.rowIds && { rowIds: input.rowIds.slice() }),
      };
      return enqueue(async engine => {
        await engine.reset(dataset);
        epoch++;
        clearCheckpoint();
        checkpoint = dataset;
      });
    },
    view(id, { sort, filters }) {
      const view: ComputeView = {
        ...(sort && { sort: sort.map(column => ({ ...column })) }),
        ...(filters && { filters: filters.map(({ id, values }) => ({ id, values: values.slice() })) }),
      };
      return enqueue(async engine => {
        const result = await engine.view(id, view);
        views.set(id, view);
        return result;
      });
    },
    window(query) {
      const request = { ...query, ...copyRange(query) };
      return enqueue(engine => engine.window(request));
    },
    summarize(query) {
      const selection = { ...query, ranges: query.ranges.map(copyRange) };
      return enqueue(engine => engine.summarize(selection));
    },
    edit(input) {
      const batch: EditBatch = input.mode === 'cells'
        ? { ...input, changes: input.changes.map(patch => ({ ...patch })) }
        : { ...input, changes: input.changes.map(({ columnId, rowIds, values }) =>
          ({ columnId, rowIds: rowIds.slice(), values: values.slice() })) };
      return enqueue(async engine => {
        const ack = await engine.edit(batch);
        if (!confirmedIds.has(batch.txId)) {
          confirmedIds.add(batch.txId);
          confirmed.push(batch);
        }
        return ack;
      });
    },
    restart() { return enqueue(restore, false); },
    dispose() {
      disposed = true;
      worker.dispose();
      void tail.then(clearCheckpoint);
    },
  };
}
