import type { CellValue } from '@opengrid-ui/core/engine';
import { filterFields, snapshotFilter } from '../engine/filters';
import { pivot } from '../engine/pivot';
import type { PivotOptions, PivotReport } from '../engine/pivot';
import { planPivot, resolvePivot } from './pivot-protocol';
import type { PivotBackend, PivotReply, PivotRequest, PivotSessionLayout, PivotSessionOptions, ProjectedValues } from './pivot-protocol';

async function project<T>(rows: readonly T[], id: string, value: PivotOptions<T>['value'], signal: AbortSignal): Promise<ProjectedValues> {
  const column = new Array<CellValue>(rows.length);
  let numeric = true;
  let started = performance.now();
  for (let slot = 0; slot < rows.length; slot++) {
    const cell = value(rows[slot]!, id);
    column[slot] = cell;
    numeric &&= typeof cell === 'number';
    if (slot % 4096 === 4095 && performance.now() - started >= 8) {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      if (signal.aborted) throw signal.reason;
      started = performance.now();
    }
  }
  return numeric ? Float64Array.from(column as number[]) : column;
}

function exchange(worker: Worker, request: PivotRequest, signal: AbortSignal): Promise<PivotReply> {
  return new Promise((resolve, reject) => {
    function cleanup() {
      worker.removeEventListener('message', receive);
      worker.removeEventListener('error', fail);
      worker.removeEventListener('messageerror', fail);
      signal.removeEventListener('abort', abort);
    }
    function receive({ data }: MessageEvent<PivotReply>) {
      if (data.id !== request.id) return;
      cleanup();
      resolve(data);
    }
    function fail(error: Event) {
      cleanup();
      reject(error);
    }
    function abort() {
      cleanup();
      reject(signal.reason);
    }
    worker.addEventListener('message', receive);
    worker.addEventListener('error', fail);
    worker.addEventListener('messageerror', fail);
    signal.addEventListener('abort', abort, { once: true });
    const transfer = request.columns.flatMap(([, values]) => values instanceof Float64Array && values.buffer instanceof ArrayBuffer ? [values.buffer] : []);
    try {
      worker.postMessage(request, transfer);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

export function createPivotSession<T>(rows: readonly T[], value: PivotOptions<T>['value'], { acceleration = 'auto' }: PivotSessionOptions = {}) {
  let worker: Worker | undefined;
  let previous: AbortController | undefined;
  let sequence = 0;
  let local = typeof Worker === 'undefined';
  let disposed = false;
  let backend: PivotBackend = 'js';
  const sent = new Set<string>();

  function useLocal() {
    worker?.terminate();
    worker = undefined;
    local = true;
    sent.clear();
  }

  function launch() {
    const next = new Worker(new URL('./worker.js', import.meta.url), { type: 'module', name: 'opengrid-pivot' });
    function failed() {
      queueMicrotask(() => { if (worker === next) useLocal(); });
    }
    next.addEventListener('error', failed);
    next.addEventListener('messageerror', failed);
    return next;
  }

  async function query(layout: PivotSessionLayout<T>, signal: AbortSignal): Promise<PivotReport> {
    function inProcess() {
      const report = pivot(rows, { ...layout, value });
      backend = 'js';
      return report;
    }
    if (local) return inProcess();
    let active: Worker;
    try {
      active = worker ??= launch();
    } catch {
      useLocal();
      return inProcess();
    }
    const plan = planPivot(layout);
    const fields = new Set([
      ...plan.rowFields, ...(plan.columnFields ?? []), ...plan.measures.map(measure => measure.columnId), ...filterFields(plan.filter),
    ]);
    const columns: Array<readonly [string, ProjectedValues]> = [];
    for (const id of fields) {
      if (!sent.has(id)) columns.push([id, await project(rows, id, value, signal)]);
      if (signal.aborted) throw signal.reason;
    }
    if (worker !== active) return inProcess();
    let reply: PivotReply;
    try {
      const result = exchange(active, { id: ++sequence, length: rows.length, columns, plan, acceleration }, signal);
      for (const [id] of columns) sent.add(id);
      reply = await result;
    } catch (error) {
      if (signal.aborted) throw error;
      useLocal();
      return inProcess();
    }
    if (signal.aborted) throw signal.reason;
    if (!reply.ok) throw new Error(reply.message);
    const report = resolvePivot(reply.result, layout.measures);
    backend = reply.backend;
    return report;
  }

  return {
    get backend() { return backend; },
    async run(layout: PivotSessionLayout<T>) {
      if (disposed) throw new Error('The pivot session is disposed');
      previous?.abort();
      const active = new AbortController();
      previous = active;
      try {
        return await query({
          ...layout, rowFields: [...layout.rowFields], measures: layout.measures.map(measure => ({ ...measure })),
          ...(layout.columnFields && { columnFields: [...layout.columnFields] }),
          ...(layout.filter && { filter: snapshotFilter(layout.filter) }),
        }, active.signal);
      } finally {
        if (previous === active) previous = undefined;
      }
    },
    dispose() {
      disposed = true;
      previous?.abort();
      useLocal();
    },
  };
}
