import { expect, it } from 'vitest';
import { createColumnEngine } from '../engine/column-engine';
import { startComputeWorker } from './host';
import type { WorkerReply, WorkerRequest } from './messages';
import { createRecoveringWorkerEngine } from './recovery';

class TestWorker extends EventTarget {
  private active = true;
  private readonly host = {
    onmessage: null as ((event: MessageEvent<WorkerRequest>) => void) | null,
    postMessage: (reply: WorkerReply) => {
      if (!this.active || this.interrupt?.(reply)) return;
      this.dispatchEvent(new MessageEvent('message', { data: structuredClone(reply) }));
    },
  };

  interrupt?: (reply: WorkerReply) => boolean;

  constructor() {
    super();
    startComputeWorker(createColumnEngine(), this.host);
  }

  postMessage(message: WorkerRequest) {
    const data = structuredClone(message);
    queueMicrotask(() => {
      if (this.active) this.host.onmessage?.(new MessageEvent('message', { data }));
    });
  }

  terminate() { this.active = false; }
}

function fixture() {
  const workers: TestWorker[] = [];
  const engine = createRecoveringWorkerEngine({
    createWorker() {
      const worker = new TestWorker();
      workers.push(worker);
      return worker as unknown as Worker;
    },
  });
  return { engine, workers };
}

const query = { viewId: 'active', rowRange: [0, 3], columnIds: ['score', 'status'] } as const;

it('restores the acknowledged dataset, view definition and columnar edit after the host reuses input buffers', async () => {
  const { engine } = fixture();
  try {
    const rowIds = ['a', 'b', 'c'];
    const score = Float64Array.of(10, 20, 30);
    const status = ['open', 'closed', 'open'];
    const sort = { id: 'score', desc: false };
    const filters = ['open'];
    const values = [5];
    await engine.reset({ rowIds, columns: { score, status }, length: 3, schemaVersion: 1 });
    await engine.view('active', { sort: [sort], filters: [{ id: 'status', values: filters }] });
    await engine.edit({ txId: 'paste', baseRevision: 0, schemaVersion: 1, mode: 'columnar-patch', changes: [
      { columnId: 'score', rowIds: ['c'], values },
    ] });
    const request = { ...query, revision: 1 };
    const before = await engine.window(request);
    expect(before).toMatchObject({ rowIds: ['c', 'a'], columns: { score: [5, 10], status: ['open', 'open'] } });

    rowIds[0] = 'reused';
    score[0] = 90;
    status[1] = 'open';
    sort.desc = true;
    filters[0] = 'closed';
    values[0] = 100;
    expect(await engine.window(request)).toEqual(before);
    await engine.restart();
    expect(await engine.window(request)).toEqual(before);
  } finally {
    engine.dispose();
  }
});

it('sends the original command when the host mutates an edit before a lost acknowledgement is retried', async () => {
  const { engine, workers } = fixture();
  try {
    await engine.reset({ columns: { score: Int32Array.of(10), status: ['open'] }, length: 1, schemaVersion: 1 });
    await engine.view('active', {});
    const patch = { columnId: 'score', rowId: '0', value: 5 };
    workers[0]!.interrupt = ({ payload }) => {
      if (payload.kind !== 'edit') return false;
      patch.value = 100;
      workers[0]!.dispatchEvent(new Event('error'));
      return true;
    };
    await expect(engine.edit({
      txId: 'edit', baseRevision: 0, schemaVersion: 1, mode: 'cells', changes: [patch],
    })).resolves.toMatchObject({ revision: 1, inverse: [{ ...patch, value: 10 }] });
    expect(workers).toHaveLength(2);
    expect((await engine.window({ ...query, revision: 1 })).columns.score).toEqual([5]);
  } finally {
    engine.dispose();
  }
});

it('captures mutable commands at submission while previous operations are queued', async () => {
  const { engine } = fixture();
  try {
    const score = Int32Array.of(20, 10);
    const pendingReset = engine.reset({ columns: { score, status: ['open', 'open'] }, length: 2, schemaVersion: 1 });
    score[0] = -100;
    const sort = { id: 'score', desc: false };
    const pendingView = engine.view('active', { sort: [sort] });
    sort.desc = true;
    const rowRange: [number, number] = [0, 2];
    const pendingWindow = engine.window({ ...query, revision: 0, rowRange });
    const pendingSummary = engine.summarize!({
      viewId: 'active', revision: 0, ranges: [{ rowRange, columnIds: ['score'] }],
    });
    rowRange[0] = 1;
    await Promise.all([pendingReset, pendingView]);
    expect(await pendingWindow).toMatchObject({ start: 0, rowIds: ['1', '0'], columns: { score: [10, 20] } });
    expect(await pendingSummary).toEqual({ count: 2, sum: 30, average: 15, min: 10, max: 20 });
  } finally {
    engine.dispose();
  }
});

it('retains the current view reference across recovery when the Worker recreates its view versions', async () => {
  const { engine } = fixture();
  try {
    await engine.reset({ columns: { score: Int32Array.of(20, 10), status: ['open', 'open'] }, length: 2, schemaVersion: 1 });
    const original = await engine.view('active', {});
    await engine.view('another', {});
    const sorted = await engine.view('active', { sort: [{ id: 'score' }] });
    const expected = { rowIds: ['1', '0'] };
    await expect(engine.window({ ...query, ...sorted })).resolves.toMatchObject(expected);

    await engine.restart();
    await expect(engine.window({ ...query, ...sorted })).resolves.toMatchObject(expected);
    await expect(engine.window({ ...query, ...original })).rejects.toThrow('The source view was replaced');
    await expect(engine.view('active', { sort: [{ id: 'score', desc: false }] })).resolves.toEqual(sorted);
  } finally {
    engine.dispose();
  }
});
