import type { CellValue } from '@opengrid-ui/core/engine';
import { normalizeCell } from '../engine/parser';
import type { FormulaValue } from '../engine/evaluate';
import { createFormulaSheet } from '../engine/sheet';
import { decodeFormulaValue, executeFormula } from './formula-protocol';
import type { FormulaCells, FormulaCommand, FormulaReply } from './formula-protocol';

function exchange(worker: Worker, command: FormulaCommand, signal: AbortSignal): Promise<FormulaReply> {
  return new Promise((resolve, reject) => {
    function cleanup() {
      worker.removeEventListener('message', receive);
      worker.removeEventListener('error', fail);
      worker.removeEventListener('messageerror', fail);
      signal.removeEventListener('abort', abort);
    }
    function receive({ data }: MessageEvent<FormulaReply>) {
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
    try {
      worker.postMessage(command);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

export function createFormulaSession(initial?: FormulaCells) {
  const seed = { ...initial };
  const confirmed = new Map<string, CellValue>();
  const lifetime = new AbortController();
  let worker: Worker | undefined;
  let local: ReturnType<typeof createFormulaSheet> | undefined;
  let fallback = typeof Worker === 'undefined';
  let started = false;
  let tail = Promise.resolve();

  function useLocal() {
    worker?.terminate();
    worker = undefined;
    fallback = true;
  }

  function launch() {
    const next = new Worker(new URL('./worker.js', import.meta.url), { type: 'module', name: 'opengrid-formulas' });
    function failed() {
      queueMicrotask(() => { if (worker === next) useLocal(); });
    }
    next.addEventListener('error', failed);
    next.addEventListener('messageerror', failed);
    return next;
  }

  async function run(command: FormulaCommand) {
    let reply: FormulaReply | undefined;
    if (!fallback) {
      try {
        worker ??= launch();
        reply = await exchange(worker, started ? command : { ...command, initial: seed }, lifetime.signal);
        if (reply.ok) started = true;
      } catch (error) {
        if (lifetime.signal.aborted) throw error;
        useLocal();
      }
    }
    if (!reply) {
      if (!local) {
        local = createFormulaSheet(seed);
        if (confirmed.size) local.apply(Object.fromEntries(confirmed));
        confirmed.clear();
      }
      reply = executeFormula(local, command);
    }
    if (!reply.ok) throw new Error(reply.message);
    if (!local && command.changes) {
      for (const [id, value] of Object.entries(command.changes)) confirmed.set(normalizeCell(id), value);
    }
    return reply;
  }

  function enqueue(command: FormulaCommand) {
    const result = tail.then(() => {
      if (lifetime.signal.aborted) throw lifetime.signal.reason;
      return run(command);
    });
    tail = result.then(() => {}, () => {});
    return result;
  }

  return {
    async apply(changes: FormulaCells): Promise<ReadonlyMap<string, FormulaValue>> {
      const { changed } = await enqueue({ changes: { ...changes } });
      return new Map(changed.map(([id, value]) => [id, decodeFormulaValue(value)]));
    },
    async get(id: string) {
      return decodeFormulaValue((await enqueue({ read: { id, raw: false } })).value);
    },
    async raw(id: string) {
      return (await enqueue({ read: { id, raw: true } })).value as CellValue;
    },
    dispose() {
      lifetime.abort();
      worker?.terminate();
      worker = undefined;
    },
  };
}
