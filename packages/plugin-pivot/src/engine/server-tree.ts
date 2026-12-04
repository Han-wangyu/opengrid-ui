import type { GridRow, GridRowSource, GridTreeViewport } from '@opengrid-ui/core';
import type { CellValue } from '@opengrid-ui/core/engine';
import { createBlockCache } from './server';
import type { BlockResult, ServerOptions, ServerQuery } from './server';
import { serverTreeLayout, serverWindow } from './server-tree-layout';
import type { ServerBranch } from './server-tree-layout';

export interface ServerTreeOptions<T> extends Pick<ServerOptions<T>, 'fetch' | 'id' | 'blockSize' | 'maxBlocks'> {
  group(row: T, parentPath: readonly CellValue[]): CellValue | undefined;
}

export interface ServerTreeSnapshot<T> {
  source: GridRowSource<T>;
  pending: boolean;
  error?: unknown;
}

function branchFor(path: readonly CellValue[], index: number): ServerBranch {
  return { key: JSON.stringify(path), path, index, expanded: true, total: undefined, failure: undefined, children: new Map() };
}

type Piece = ReturnType<typeof serverWindow>[number];
const pieceKey = ({ branch, block }: Piece) => JSON.stringify([branch.key, block]);

export function createServerTree<T>({ id, group, ...options }: ServerTreeOptions<T>, initialQuery: ServerQuery = {}) {
  let root = branchFor([], 0);
  let epoch = 0;
  let nextWindow = 0;
  const paths = new Map([[root.key, root]]);
  const subscribers = new Set<() => void>();
  let viewport = { projection: '', blocks: new Map<string, BlockResult<T>>() };
  const cache = createBlockCache({
    ...options,
    validate({ rows, total }, { range: [start, end] }) {
      if (!Number.isSafeInteger(total) || total < 0 || rows.length !== Math.max(0, Math.min(total, end) - start)) {
        throw new Error('A server block must return its total and all available rows in the requested range');
      }
    },
    onTotal(path, total) {
      const branch = paths.get(JSON.stringify(path))!;
      if (branch.total !== total) {
        branch.total = total;
        publish();
      }
    },
  }, initialQuery);

  let snapshot = makeSnapshot();

  function publish() {
    snapshot = makeSnapshot();
    for (const listener of subscribers) listener();
  }

  function toggle(parent: ServerBranch, path: readonly CellValue[], index: number) {
    const key = JSON.stringify(path);
    const child = parent.children.get(key);
    if (child) {
      child.index = index;
      child.expanded = !child.expanded;
    } else {
      const opened = branchFor(path, index);
      parent.children.set(key, opened);
      paths.set(key, opened);
    }
    publish();
  }

  function retry(branch?: ServerBranch) {
    let changed = false;
    for (const target of branch ? [branch] : paths.values()) {
      if (target.failure) {
        target.failure = undefined;
        changed = true;
      }
    }
    if (changed) publish();
  }

  function makeSnapshot(): ServerTreeSnapshot<T> {
    const { spans, length, branches, failure } = serverTreeLayout(root);
    const currentEpoch = epoch;
    function rowAt(piece: Piece, value: T, index: number): GridRow<T> {
      const parent = piece.branch;
      const key = group(value, parent.path);
      const depth = parent.path.length;
      if (key === undefined) return {
        id: JSON.stringify([parent.path, id(value)]), value, tree: { depth },
      };
      const path = [...parent.path, key];
      const rowId = JSON.stringify(path);
      const state = branches.get(rowId);
      return {
        id: rowId, value,
        tree: { depth, branch: {
          expanded: !!state,
          pending: state?.pending ?? false,
          toggle() { if (epoch === currentEpoch) toggle(parent, path, index); },
          ...(state?.failed && { retry: () => { if (epoch === currentEpoch) retry(paths.get(rowId)); } }),
        } },
      };
    }

    const retained = (piece: Piece, projection: string) =>
      viewport.projection === projection ? viewport.blocks.get(pieceKey(piece)) : undefined;

    function append(output: (GridRow<T> | undefined)[], result: BlockResult<T>, piece: Piece, start: number) {
      const rows = result.rows.slice(piece.index - piece.block, piece.index - piece.block + piece.length);
      rows.forEach((value, i) => {
        output[piece.display - start + i] = rowAt(piece, value, piece.index + i);
      });
    }

    async function load(start: number, end: number, columns: readonly string[], keepViewport: boolean, signal?: AbortSignal) {
      end = Math.min(end, length);
      const output = new Array<GridRow<T> | undefined>(Math.max(0, end - start)).fill(undefined);
      const cancelled = () => epoch !== currentEpoch || signal?.aborted;
      if (cancelled()) return output;
      const ticket = keepViewport ? ++nextWindow : nextWindow;
      const projection = JSON.stringify(columns);
      const blocks = new Map<string, BlockResult<T>>();
      await Promise.all(serverWindow(spans, start, end, cache.blockSize).map(async piece => {
        const failureKey = JSON.stringify([piece.block, projection]);
        try {
          const previous = retained(piece, projection);
          if (!previous && piece.branch.failure?.blocks.has(failureKey)) return;
          const data = await cache.read(piece.branch.path, piece.block, columns, previous, signal);
          if (cancelled()) return;
          if (keepViewport) blocks.set(pieceKey(piece), data);
          append(output, data, piece, start);
        } catch (error) {
          if (cancelled()) return;
          const first = !piece.branch.failure;
          const failure = piece.branch.failure ??= { error: error ?? new Error('Unable to load server rows'), blocks: new Set() };
          failure.blocks.add(failureKey);
          if (first) publish();
        }
      }));
      if (cancelled()) return output.fill(undefined);
      if (keepViewport && ticket === nextWindow) viewport = { projection, blocks };
      return output;
    }

    const tree: GridTreeViewport<T> = {
      peek(start, end, columns) {
        const output = new Array<GridRow<T> | undefined>(Math.max(0, Math.min(end, length) - start)).fill(undefined);
        if (epoch !== currentEpoch) return output;
        const projection = JSON.stringify(columns);
        for (const piece of serverWindow(spans, start, Math.min(end, length), cache.blockSize)) {
          const data = cache.peek(piece.branch.path, piece.block, columns) ?? retained(piece, projection);
          if (data) append(output, data, piece, start);
        }
        return output;
      },
      read(start, end, columns, signal) { return load(start, end, columns, true, signal); },
    };
    return {
      source: {
        length, tree,
        async read(start, end, columns) {
          const rows = await load(start, end, columns, false);
          return rows.map(row => {
            if (!row) throw new Error('The requested server rows are unavailable');
            return row;
          });
        },
      },
      pending: root.total === undefined && !root.failure,
      ...(failure && { error: failure.error }),
    };
  }

  function reset(next?: ServerQuery) {
    epoch++;
    cache.invalidate(next);
    viewport = { projection: '', blocks: new Map() };
    root = branchFor([], 0);
    paths.clear();
    paths.set(root.key, root);
    publish();
  }

  const refresh = () => reset();

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      subscribers.add(listener);
      return () => { subscribers.delete(listener); };
    },
    retry: () => retry(),
    setQuery: (next: ServerQuery) => reset(next),
    refresh,
    dispose: refresh,
  };
}
