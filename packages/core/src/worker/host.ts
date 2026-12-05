import type { ComputeEngine } from '../engine/protocol';
import { isSupersededView } from '../engine/view-error';
import type { WorkerCommand, WorkerReply, WorkerRequest, WorkerResult } from './messages';

interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerReply): void;
}

export function startComputeWorker(backend: ComputeEngine | Promise<ComputeEngine>, host: WorkerScope = self) {
  let revision = 0;
  let epoch = 0;
  let queue = Promise.resolve();
  const initialized = Promise.resolve(backend);
  void initialized.catch(() => {});

  async function execute(engine: ComputeEngine, command: WorkerCommand): Promise<WorkerResult> {
    switch (command.kind) {
      case 'reset':
        await engine.reset(command.dataset);
        revision = 0;
        return { kind: 'reset' };
      case 'view': return { kind: 'view', value: await engine.view(command.id, command.options) };
      case 'window': return { kind: 'window', value: await engine.window(command.query) };
      case 'summarize':
        if (!engine.summarize) throw new Error('The compute engine does not support selection summaries');
        return { kind: 'summarize', value: await engine.summarize(command.query) };
      case 'edit': {
        const value = await engine.edit(command.batch);
        revision = Math.max(revision, value.revision);
        return { kind: 'edit', value };
      }
    }
  }

  host.onmessage = ({ data }: MessageEvent<WorkerRequest>) => {
    queue = queue.then(async () => {
      let payload: WorkerResult;
      try {
        const engine = await initialized;
        if (data.protocolVersion !== 1) throw new Error('Unsupported protocol version');
        if (data.payload.kind === 'reset' && data.datasetEpoch > epoch) epoch = data.datasetEpoch;
        if (data.datasetEpoch !== epoch) throw new Error('Stale dataset epoch');
        payload = await execute(engine, data.payload);
      } catch (error) {
        payload = {
          kind: 'error',
          message: error instanceof Error ? error.message : String(error),
          ...(isSupersededView(error) && { supersededView: true }),
        };
      }
      const reply: WorkerReply = { ...data, revision, payload };
      host.postMessage(reply);
    });
  };
}
