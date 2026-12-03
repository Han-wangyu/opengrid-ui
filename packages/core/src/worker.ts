import { createColumnEngine } from './engine/column-engine';
import type { WorkerCommand, WorkerReply, WorkerRequest, WorkerResult } from './worker/messages';

const engine = createColumnEngine();
let revision = 0;
let epoch = 0;
let queue = Promise.resolve();

async function execute(command: WorkerCommand): Promise<WorkerResult> {
  switch (command.kind) {
    case 'reset':
      await engine.reset(command.dataset);
      revision = 0;
      return { kind: 'reset' };
    case 'view': return { kind: 'view', value: await engine.view(command.id, command.options) };
    case 'window': return { kind: 'window', value: await engine.window(command.query) };
    case 'edit': {
      const value = await engine.edit(command.batch);
      revision = Math.max(revision, value.revision);
      return { kind: 'edit', value };
    }
  }
}

self.onmessage = ({ data }: MessageEvent<WorkerRequest>) => {
  queue = queue.then(async () => {
    let payload: WorkerResult;
    try {
      if (data.protocolVersion !== 1) throw new Error('Unsupported protocol version');
      if (data.payload.kind === 'reset' && data.datasetEpoch > epoch) epoch = data.datasetEpoch;
      if (data.datasetEpoch !== epoch) throw new Error('Stale dataset epoch');
      payload = await execute(data.payload);
    } catch (error) {
      payload = { kind: 'error', message: error instanceof Error ? error.message : String(error) };
    }
    const reply: WorkerReply = { ...data, revision, payload };
    self.postMessage(reply);
  });
};
