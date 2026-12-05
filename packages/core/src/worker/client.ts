import { createColumnEngine } from '../engine/column-engine';
import type { ComputeEngine } from '../engine/protocol';
import { SupersededViewError } from '../engine/view-error';
import type { WorkerCommand, WorkerReply, WorkerRequest, WorkerResult } from './messages';

interface Pending {
  epoch: number;
  resolve(value: WorkerResult): void;
  reject(error: Error): void;
}

export interface WorkerEngineOptions {
  createWorker?: () => Worker;
  initialEpoch?: number;
  transferDataset?: boolean;
}

export class WorkerTransportError extends Error {}

export function createWorkerEngine({
  initialEpoch = 0,
  transferDataset = false,
  createWorker = () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }),
}: WorkerEngineOptions = {}): ComputeEngine & Required<Pick<ComputeEngine, 'summarize'>> {
  const worker = createWorker();
  const pending = new Map<string, Pending>();
  let epoch = initialEpoch;
  let revision = 0;
  let sequence = 0;
  let failure: Error | undefined;

  function close(error: Error) {
    failure = error;
    worker.terminate();
    for (const entry of pending.values()) entry.reject(error);
    pending.clear();
  }
  worker.addEventListener('error', event => close(new WorkerTransportError(event.message || 'The compute worker failed')));
  worker.addEventListener('messageerror', () => close(new WorkerTransportError('A compute worker message could not be read')));
  worker.addEventListener('message', ({ data }: MessageEvent<WorkerReply>) => {
    const entry = pending.get(data.requestId);
    if (!entry) return;
    pending.delete(data.requestId);
    if (data.protocolVersion !== 1 || data.datasetEpoch !== entry.epoch || entry.epoch !== epoch) {
      entry.reject(new Error('Stale compute response'));
    } else if (data.payload.kind === 'error') {
      const Failure = data.payload.supersededView ? SupersededViewError : Error;
      entry.reject(new Failure(data.payload.message));
    } else {
      revision = Math.max(revision, data.revision);
      entry.resolve(data.payload);
    }
  });

  function send<T extends Exclude<WorkerResult['kind'], 'error'>>(
    command: WorkerCommand & { kind: T },
    transfer?: Transferable[],
  ): Promise<Extract<WorkerResult, { kind: T }>> {
    return new Promise((resolve, reject) => {
      if (failure) { reject(failure); return; }
      const requestId = String(++sequence);
      const message: WorkerRequest = { protocolVersion: 1, datasetEpoch: epoch, revision, requestId, payload: command };
      pending.set(requestId, {
        epoch,
        reject,
        resolve(result) {
          if (result.kind !== command.kind) reject(new Error('Unexpected compute response'));
          else resolve(result as Extract<WorkerResult, { kind: T }>);
        },
      });
      try {
        worker.postMessage(message, transfer ?? []);
      } catch (error) {
        pending.delete(requestId);
        reject(error);
      }
    });
  }

  return {
    async reset(dataset) {
      epoch++;
      revision = 0;
      const transfer = transferDataset ? [...new Set(Object.values(dataset.columns).flatMap(column =>
        ArrayBuffer.isView(column) && column.buffer instanceof ArrayBuffer ? [column.buffer] : []))] : [];
      await send({ kind: 'reset', dataset }, transfer);
    },
    async view(id, options) { return (await send({ kind: 'view', id, options })).value; },
    async window(query) { return (await send({ kind: 'window', query })).value; },
    async summarize(query) { return (await send({ kind: 'summarize', query })).value; },
    async edit(batch) { return (await send({ kind: 'edit', batch })).value; },
    dispose() { close(new Error('Compute engine disposed')); },
  };
}

export function createDefaultEngine(length: number, workerThreshold = 5_000): ComputeEngine {
  return typeof Worker !== 'undefined' && length > workerThreshold ? createWorkerEngine() : createColumnEngine();
}
