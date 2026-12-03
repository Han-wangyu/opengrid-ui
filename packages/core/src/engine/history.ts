import type { CellPatch, ColumnarPatch, ComputeEngine, EditAck, EditBatch } from './protocol';

export type PatchCommit = (patches: readonly CellPatch[]) => Promise<EditAck>;

export function patchCommit(engine: ComputeEngine, options: {
  revision(): number;
  schemaVersion: number;
  change(ack: EditAck): Promise<void> | void;
}): PatchCommit {
  let sequence = 0;
  const session = Math.random().toString(36).slice(2);
  return async patches => {
    const metadata = { txId: `${session}-${++sequence}`, baseRevision: options.revision(), schemaVersion: options.schemaVersion };
    let batch: EditBatch;
    if (patches.length >= 128) {
      const columns = new Map<string, { columnId: string; rowIds: string[]; values: ColumnarPatch['values'][number][] }>();
      for (const patch of patches) {
        let column = columns.get(patch.columnId);
        if (!column) columns.set(patch.columnId, column = { columnId: patch.columnId, rowIds: [], values: [] });
        column.rowIds.push(patch.rowId);
        column.values.push(patch.value);
      }
      batch = { ...metadata, mode: 'columnar-patch', changes: [...columns.values()] };
    } else {
      batch = { ...metadata, mode: 'cells', changes: patches };
    }
    const ack = await engine.edit(batch);
    await options.change(ack);
    return ack;
  };
}

export function commandHistory(submit: PatchCommit, limit = 100) {
  const undo: (readonly CellPatch[])[] = [];
  const redo: (readonly CellPatch[])[] = [];
  let tail = Promise.resolve();
  function run(task: () => Promise<void>): Promise<void> {
    const next = tail.then(task);
    tail = next.catch(() => {});
    return next;
  }
  async function move(from: (readonly CellPatch[])[], to: (readonly CellPatch[])[]) {
    const patches = from[from.length - 1];
    if (!patches) return;
    const ack = await submit(patches);
    from.pop();
    to.push(ack.inverse);
  }

  return {
    apply(patches: readonly CellPatch[]) {
      return run(async () => {
        if (!patches.length) return;
        const ack = await submit(patches);
        undo.push(ack.inverse);
        if (undo.length > limit) undo.shift();
        redo.length = 0;
      });
    },
    undo: () => run(() => move(undo, redo)),
    redo: () => run(() => move(redo, undo)),
  };
}
