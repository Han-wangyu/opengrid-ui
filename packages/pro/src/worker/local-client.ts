import { localPage, localResult } from '../query/local';
import { fieldKey, localPlan, projectValue } from '../query/local-plan';
import type { GridQuery } from '../query/contract';
import type { LocalField, LocalValue } from '../query/local-plan';
import { columnValue, leafColumns } from '../schema/columns';
import type { ProColumn } from '../schema/columns';
import type { LocalReply, LocalRequest, LocalValues } from './protocol';

const workerThreshold = 5_000;

async function project<T>(rows: readonly T[], read: (row: T) => LocalValue, signal: AbortSignal): Promise<LocalValues> {
  const values = new Array<LocalValue>(rows.length);
  let numeric = true;
  let started = performance.now();
  for (let index = 0; index < rows.length; index++) {
    const value = read(rows[index]!);
    values[index] = value;
    numeric &&= typeof value === 'number';
    if (index % 4096 === 4095 && performance.now() - started >= 8) {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      if (signal.aborted) throw signal.reason;
      started = performance.now();
    }
  }
  return numeric ? Float64Array.from(values as number[]) : values;
}

function exchange(worker: Worker, input: LocalRequest, signal: AbortSignal): Promise<LocalReply> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      worker.removeEventListener('message', receive);
      worker.removeEventListener('error', fail);
      worker.removeEventListener('messageerror', fail);
      signal.removeEventListener('abort', abort);
    };
    function receive({ data }: MessageEvent<LocalReply>) {
      if (data.id !== input.id) return;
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
    const transfer = input.columns.flatMap(([, column]) => column instanceof Float64Array && column.buffer instanceof ArrayBuffer ? [column.buffer] : []);
    try {
      worker.postMessage(input, transfer);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

export function createLocalQuery<T>() {
  let worker: Worker | undefined;
  let source: readonly T[] | undefined;
  let schema: readonly ProColumn<T>[] | undefined;
  let sequence = 0;
  const sent = new Set<string>();

  function invalidate() {
    worker?.terminate();
    worker = undefined;
    sent.clear();
  }

  function startWorker() {
    const next = new Worker(new URL('./worker.js', import.meta.url), { type: 'module', name: 'opengrid-local-query' });
    function stop() {
      queueMicrotask(() => { if (worker === next) invalidate(); });
    }
    next.addEventListener('error', stop);
    next.addEventListener('messageerror', stop);
    return next;
  }

  return {
    invalidate,
    async run(rows: readonly T[], columns: readonly ProColumn<T>[], query: GridQuery, signal: AbortSignal) {
      if (source !== rows || schema !== columns) {
        invalidate();
        source = rows;
        schema = columns;
      }
      if (rows.length <= workerThreshold || typeof Worker === 'undefined') return localResult(rows, columns, query);
      if (!query.sorting.length && !query.filters.length) return localPage(rows, query.pagination);
      const lookup = new Map(leafColumns(columns).map(column => [column.id, column]));
      const plan = localPlan(query, id => lookup.get(id)?.valueType);
      const fields = new Map<string, LocalField>();
      for (const { field } of [...plan.filters, ...plan.sorting]) fields.set(fieldKey(field), field);
      if (!fields.size) return localPage(rows, query.pagination);
      let active: Worker;
      try {
        active = worker ??= startWorker();
      } catch {
        return localResult(rows, columns, query);
      }
      const projected: Array<readonly [string, LocalValues]> = [];
      for (const [key, { id, kind }] of fields) {
        if (sent.has(key)) continue;
        const column = lookup.get(id);
        projected.push([key, await project(rows, row => projectValue(kind, column && columnValue(column, row)), signal)]);
      }
      if (signal.aborted) throw signal.reason;
      if (worker !== active) return localResult(rows, columns, query);
      try {
        const response = exchange(active, { id: ++sequence, length: rows.length, plan, pagination: query.pagination, columns: projected }, signal);
        for (const [key] of projected) sent.add(key);
        const result = await response;
        return { total: result.total, rows: result.rows.map(slot => rows[slot]!) };
      } catch (error) {
        if (signal.aborted) throw error;
        if (worker === active) invalidate();
        return localResult(rows, columns, query);
      }
    },
  };
}
