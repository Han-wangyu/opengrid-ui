import type { CellValue, SortColumn } from '@opengrid-ui/core/engine';
import type { GridRowSource } from '@opengrid-ui/core';
import { snapshotFilter } from './filters';
import type { FilterExpression } from './filters';

export interface ServerQuery {
  sorting?: readonly SortColumn[];
  filter?: FilterExpression;
  groups?: readonly string[];
}

export interface BlockRequest {
  groupPath: readonly CellValue[];
  range: readonly [start: number, end: number];
  columns: readonly string[];
  query: ServerQuery;
  signal: AbortSignal;
}

export interface BlockResult<T> {
  rows: readonly T[];
  total: number;
}

export interface ServerOptions<T> {
  fetch(request: BlockRequest): Promise<BlockResult<T>>;
  id(row: T): string;
  blockSize?: number;
  maxBlocks?: number;
  onTotal?(groupPath: readonly CellValue[], total: number): void;
}

type CacheOptions<T> = Omit<ServerOptions<T>, 'id'>;

function snapshotQuery(query: ServerQuery): ServerQuery {
  return {
    ...query,
    ...(query.groups && { groups: query.groups.slice() }),
    ...(query.sorting && { sorting: query.sorting.map(sort => ({ ...sort })) }),
    ...(query.filter && { filter: snapshotFilter(query.filter) }),
  };
}

function untilAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    void work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

export function createBlockCache<T>({
  fetch, blockSize = 100, maxBlocks = 32, onTotal,
}: CacheOptions<T>, initialQuery: ServerQuery = {}) {
  if (!Number.isInteger(blockSize) || blockSize < 1 || !Number.isInteger(maxBlocks) || maxBlocks < 1) {
    throw new Error('Positive block size and cache limit are required');
  }
  interface Block {
    promise: Promise<BlockResult<T>>;
    controller: AbortController;
    readers: number;
    result?: BlockResult<T>;
  }
  const cache = new Map<string, Block>();
  let query = snapshotQuery(initialQuery);
  let settled = 0;

  function invalidate(next?: ServerQuery) {
    if (next) query = snapshotQuery(next);
    const reason = new DOMException('Server row query was superseded', 'AbortError');
    for (const block of cache.values()) block.controller.abort(reason);
    cache.clear();
    settled = 0;
  }

  function trim() {
    for (const [key, block] of cache) {
      if (settled <= maxBlocks) break;
      if (block.result) {
        cache.delete(key);
        settled--;
      }
    }
  }

  const blockKey = (path: readonly CellValue[], start: number, columns: readonly string[]) => JSON.stringify([path, start, columns]);

  function consume(key: string, block: Block, signal?: AbortSignal) {
    if (block.result) return block.promise;
    block.readers++;
    return (signal ? untilAbort(block.promise, signal) : block.promise).finally(() => {
      if (--block.readers || block.result) return;
      // A replacement viewport can attach to an overlapping block before cleanup.
      queueMicrotask(() => {
        if (block.readers || block.result || cache.get(key) !== block) return;
        cache.delete(key);
        block.controller.abort();
      });
    });
  }

  function read(path: readonly CellValue[], start: number, columns: readonly string[], previous?: BlockResult<T>, signal?: AbortSignal) {
    if (signal?.aborted) return Promise.reject(signal.reason);
    const key = blockKey(path, start, columns);
    const cached = cache.get(key);
    if (cached) {
      cache.delete(key);
      cache.set(key, cached);
      return consume(key, cached, signal);
    }
    if (previous) return Promise.resolve(previous);
    const controller = new AbortController();
    const request: BlockRequest = {
      groupPath: path.slice(), range: [start, start + blockSize], columns: columns.slice(), query, signal: controller.signal,
    };
    function check() {
      if (controller.signal.aborted) throw controller.signal.reason;
    }
    const block: Block = {
      controller,
      readers: 0,
      promise: Promise.resolve().then(() => {
        check();
        return untilAbort(fetch(request), controller.signal);
      }).then(result => {
        check();
        const { rows, total } = result;
        const end = Math.min(total, request.range[1]);
        if (!Number.isSafeInteger(total) || total < 0 || rows.length !== Math.max(0, end - start)) {
          throw new Error('A server block must return its total and all available rows in the requested range');
        }
        block.result = result;
        settled++;
        trim();
        onTotal?.(request.groupPath, total);
        return result;
      }).catch(error => {
        if (cache.get(key) === block) {
          cache.delete(key);
          if (block.result) settled--;
        }
        throw error;
      }),
    };
    cache.set(key, block);
    return consume(key, block, signal);
  }

  return {
    blockSize, read, invalidate,
    peek: (path: readonly CellValue[], start: number, columns: readonly string[]) => cache.get(blockKey(path, start, columns))?.result,
  };
}

export function createServerRows<T>({ id, ...options }: ServerOptions<T>) {
  const cache = createBlockCache(options);
  const { blockSize } = cache;
  let version = 0;
  function invalidate(next?: ServerQuery) {
    version++;
    cache.invalidate(next);
  }

  function source(length: number, groupPath: readonly CellValue[] = []): GridRowSource<T> {
    const epoch = version;
    const path = groupPath.slice();
    function check(signal?: AbortSignal) {
      if (epoch !== version) throw new Error('Server row source was superseded');
      signal?.throwIfAborted();
    }
    return {
      length,
      async read(start, end, columns, signal) {
        check(signal);
        end = Math.min(end, length);
        if (start >= end) return [];
        const blockStart = Math.floor(start / blockSize) * blockSize;
        const pending: Promise<BlockResult<T>>[] = [];
        for (let index = blockStart; index < end; index += blockSize) {
          pending.push(cache.read(path, index, columns, undefined, signal));
        }
        const data = await Promise.all(pending);
        check(signal);
        const rows = data.flatMap(({ rows }, index) => {
          const offset = blockStart + index * blockSize;
          return rows.slice(Math.max(0, start - offset), end - offset);
        });
        if (rows.length !== end - start) throw new Error('The requested server rows are unavailable');
        return rows.map(value => ({ id: id(value), value }));
      },
    };
  }

  return { source, invalidate, dispose: () => invalidate({}) };
}
