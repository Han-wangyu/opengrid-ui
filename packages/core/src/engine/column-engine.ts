import { ColumnStore } from './column-store';
import { createRangeStats } from './range-stats';
import { SupersededViewError } from './view-error';
import { indexView, sameView } from './view-index';
import type { NumericFilter, NumericSort } from './view-index';
import type { ComputeEngine, ComputeView, Dataset, EditAck, EditBatch, ViewReference, ViewportRange } from './protocol';

interface View {
  version: number;
  options: ComputeView;
  index: Uint32Array | null;
  dependencies: ReadonlySet<string>;
  dirty: boolean;
}

function clampRows(length: number, [from, to]: ViewportRange['rowRange']) {
  const start = Math.max(0, Math.min(length, from));
  return [start, Math.max(start, Math.min(length, to))] as const;
}

export function createColumnEngine(numericSort?: NumericSort, numericFilter?: NumericFilter): ComputeEngine {
  let store: ColumnStore | undefined;
  let revision = 0;
  let viewVersion = 0;
  const views = new Map<string, View>();
  const acknowledgements = new Map<string, EditAck>();

  function dataset() {
    if (!store) throw new Error('Reset a dataset before using the engine');
    return store;
  }

  function refresh(view: View, current: ColumnStore) {
    if (view.dirty) {
      view.index = indexView(current, view.options, numericSort, numericFilter);
      view.dirty = false;
    }
    return view.index?.length ?? current.length;
  }

  function resolveView({ viewId, revision: expected, viewVersion: expectedView }: ViewReference) {
    const current = dataset();
    if (expected !== revision) {
      const Conflict = expected < revision ? SupersededViewError : Error;
      throw new Conflict(`Revision conflict. Expected ${expected}, current ${revision}`);
    }
    const view = views.get(viewId);
    if (expectedView !== undefined && expectedView !== view?.version) throw new SupersededViewError('The source view was replaced');
    if (!view) throw new Error(`Unknown view ${viewId}`);
    return { current, view, length: refresh(view, current) };
  }

  return {
    async reset(input: Dataset) {
      store = new ColumnStore(input);
      revision = 0;
      views.clear();
      acknowledgements.clear();
    },
    async view(viewId: string, options: ComputeView) {
      const current = dataset();
      const prior = views.get(viewId);
      if (prior && sameView(prior.options, options)) {
        return { viewId, revision, viewVersion: prior.version, length: refresh(prior, current) };
      }
      const definition: ComputeView = {
        sort: options.sort?.map(column => ({ ...column })) ?? [],
        filters: options.filters?.map(({ id, values }) => ({ id, values: [...values] })) ?? [],
      };
      const dependencies = new Set([...(options.sort ?? []), ...(options.filters ?? [])].map(column => column.id));
      const view: View = { version: ++viewVersion, options: definition, index: null, dependencies, dirty: true };
      const length = refresh(view, current);
      views.set(viewId, view);
      return { viewId, revision, viewVersion: view.version, length };
    },
    async window(query) {
      const { rowRange, columnIds } = query;
      const { current, view, length } = resolveView(query);
      const [start, end] = clampRows(length, rowRange);
      const slotAt = (offset: number) => view.index?.[offset + start] ?? offset + start;
      const rowIds = Array.from({ length: end - start }, (_, offset) => current.id(slotAt(offset)));
      const columns = Object.fromEntries(columnIds.map(id => {
        const column = current.column(id);
        return [id, rowIds.map((_, offset) => current.value(column, slotAt(offset)))];
      }));
      return { revision, start, rowIds, columns };
    },
    async summarize(query) {
      const { current, view, length } = resolveView(query);
      const stats = createRangeStats();
      const order = view.index;
      for (const { rowRange, columnIds } of query.ranges) {
        const [start, end] = clampRows(length, rowRange);
        const columns = columnIds.map(id => current.column(id));
        for (let offset = start; offset < end; offset++) {
          const slot = order?.[offset] ?? offset;
          for (const column of columns) stats.add(current.value(column, slot));
        }
      }
      return stats.result();
    },
    async edit(batch: EditBatch) {
      const current = dataset();
      const prior = acknowledgements.get(batch.txId);
      if (prior) return prior;
      if (batch.schemaVersion !== current.schemaVersion) throw new Error('Schema revision conflict');
      if (batch.baseRevision !== revision) throw new Error(`Revision conflict. Expected ${batch.baseRevision}, current ${revision}`);
      const inverse = current.apply(batch);
      const edited = [...new Set(inverse.map(change => change.columnId))];
      for (const view of views.values()) {
        if (edited.some(column => view.dependencies.has(column))) view.dirty = true;
      }
      const ack = { txId: batch.txId, revision: ++revision, inverse };
      acknowledgements.set(batch.txId, ack);
      return ack;
    },
    dispose() {
      store = undefined;
      views.clear();
      acknowledgements.clear();
    },
  };
}
