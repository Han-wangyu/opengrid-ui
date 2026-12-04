import type { CellPatch, CellValue, ColumnarPatch, ComputeEngine, EditAck, EditBatch } from './protocol';

export type PatchCommit = (patches: readonly CellPatch[]) => Promise<EditAck>;
type ReadCell = (rowId: string, columnId: string, observed: CellValue) => CellValue;
type PreparePatches = (readCell: ReadCell) => Promise<readonly CellPatch[]>;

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

export function createHistory(limit = 100) {
  const undo: (readonly CellPatch[])[] = [];
  const redo: (readonly CellPatch[])[] = [];
  const writes = new Map<string, Map<string, { sequence: number; value: CellValue }>>();
  let sequence = 0;
  let pending = 0;
  let tail = Promise.resolve();
  function run(task: () => Promise<void>): Promise<void> {
    pending++;
    const next = tail.then(task).finally(() => {
      if (--pending === 0) writes.clear();
    });
    tail = next.catch(() => {});
    return next;
  }
  async function commit(patches: readonly CellPatch[], write: PatchCommit) {
    const ack = await write(patches);
    sequence++;
    if (pending > 1) {
      for (const { rowId, columnId, value } of patches) {
        let row = writes.get(rowId);
        if (!row) writes.set(rowId, row = new Map());
        row.set(columnId, { sequence, value });
      }
    }
    return ack;
  }
  async function move(from: (readonly CellPatch[])[], to: (readonly CellPatch[])[], write: PatchCommit) {
    const patches = from[from.length - 1];
    if (!patches) return;
    const ack = await commit(patches, write);
    from.pop();
    to.push(ack.inverse);
  }

  return {
    apply(input: readonly CellPatch[] | PreparePatches, write: PatchCommit) {
      const observedAt = sequence;
      return run(async () => {
        const patches = typeof input === 'function' ? await input((rowId, columnId, observed) => {
          const pendingWrite = writes.get(rowId)?.get(columnId);
          return pendingWrite && pendingWrite.sequence > observedAt ? pendingWrite.value : observed;
        }) : input;
        if (!patches.length) return;
        const ack = await commit(patches, write);
        undo.push(ack.inverse);
        if (undo.length > limit) undo.shift();
        redo.length = 0;
      });
    },
    undo: (write: PatchCommit) => run(() => move(undo, redo, write)),
    redo: (write: PatchCommit) => run(() => move(redo, undo, write)),
  };
}

export function commandHistory(submit: PatchCommit, limit = 100) {
  const history = createHistory(limit);
  return {
    apply: (patches: readonly CellPatch[]) => history.apply(patches, submit),
    undo: () => history.undo(submit),
    redo: () => history.redo(submit),
  };
}
