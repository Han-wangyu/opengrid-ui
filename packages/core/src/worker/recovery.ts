import { createWorkerEngine, WorkerTransportError } from './client';
import type { WorkerEngineOptions } from './client';
import type { ComputeEngine, ComputeView, Dataset, EditBatch, ViewReference, ViewportRange } from '../engine/protocol';
import { SupersededViewError } from '../engine/view-error';
import { sameView } from '../engine/view-index';

export interface RecoveringWorkerOptions extends Omit<WorkerEngineOptions, 'transferDataset' | 'initialEpoch'> {
  onRestart?(): void;
}

export interface RecoveringEngine extends ComputeEngine {
  restart(): Promise<void>;
}

function copyRange({ rowRange: [start, end], columnIds }: ViewportRange): ViewportRange {
  return { rowRange: [start, end], columnIds: columnIds.slice() };
}

interface RestorableView {
  definition: ComputeView;
  version: number;
  workerVersion: number | undefined;
}

export function createRecoveringWorkerEngine(options: RecoveringWorkerOptions = {}): RecoveringEngine {
  let worker = createWorkerEngine(options);
  let checkpoint: Dataset | undefined;
  const confirmed: EditBatch[] = [];
  const confirmedIds = new Set<string>();
  const views = new Map<string, RestorableView>();
  let viewVersion = 0;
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
      for (const [id, view] of views) view.workerVersion = (await worker.view(id, view.definition)).viewVersion;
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

  function workerView<T extends ViewReference>(query: T): T {
    if (query.viewVersion === undefined) return query;
    const view = views.get(query.viewId);
    if (view?.version !== query.viewVersion) throw new SupersededViewError('The source view was replaced');
    return { ...query, viewVersion: view.workerVersion ?? view.version };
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
        const prior = views.get(id);
        const version = prior && sameView(prior.definition, view) ? prior.version : ++viewVersion;
        views.set(id, { definition: view, version, workerVersion: result.viewVersion });
        return { ...result, viewVersion: version };
      });
    },
    window(query) {
      const request = { ...query, ...copyRange(query) };
      return enqueue(engine => engine.window(workerView(request)));
    },
    summarize(query) {
      const selection = { ...query, ranges: query.ranges.map(copyRange) };
      return enqueue(engine => engine.summarize(workerView(selection)));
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
