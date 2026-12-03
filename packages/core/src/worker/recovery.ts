import { createWorkerEngine, WorkerTransportError } from './client';
import type { WorkerEngineOptions } from './client';
import type { ComputeEngine, ComputeView, Dataset, EditBatch } from '../engine/protocol';

export interface RecoveringWorkerOptions extends Omit<WorkerEngineOptions, 'transferDataset' | 'initialEpoch'> {
  onRestart?(): void;
}

export interface RecoveringEngine extends ComputeEngine {
  restart(): Promise<void>;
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
    reset(dataset) {
      return enqueue(async engine => {
        await engine.reset(dataset);
        epoch++;
        checkpoint = dataset;
        views.clear();
        confirmed.length = 0;
        confirmedIds.clear();
      });
    },
    view(id, view) {
      return enqueue(async engine => {
        const result = await engine.view(id, view);
        views.set(id, view);
        return result;
      });
    },
    window(query) { return enqueue(engine => engine.window(query)); },
    summarize(query) { return enqueue(engine => engine.summarize(query)); },
    edit(batch) {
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
    dispose() { disposed = true; worker.dispose(); },
  };
}
