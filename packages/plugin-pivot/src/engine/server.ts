import type { CellValue, SortColumn } from '@opengrid-ui/core/engine';
import type { GridRowSource } from '@opengrid-ui/core';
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

type CacheOptions<T> = Pick<ServerOptions<T>, 'fetch' | 'blockSize' | 'maxBlocks' | 'onTotal'> & {
  validate?(result: BlockResult<T>, request: BlockRequest): void;
};

export function createBlockCache<T>({
  fetch, blockSize = 100, maxBlocks = 32, onTotal, validate,
}: CacheOptions<T>, initialQuery: ServerQuery = {}) {
  if (!Number.isInteger(blockSize) || blockSize < 1 || !Number.isInteger(maxBlocks) || maxBlocks < 1) {
    throw new Error('Positive block size and cache limit are required');
  }
  interface Block {
    promise: Promise<BlockResult<T>>;
    controller: AbortController;
    result?: BlockResult<T>;
  }
  const cache = new Map<string, Block>();
  let query = initialQuery;
  let settled = 0;

  function invalidate(next = query) {
    query = next;
    for (const block of cache.values()) block.controller.abort();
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

  function read(path: readonly CellValue[], start: number, columns: readonly string[], previous?: BlockResult<T>) {
    const key = blockKey(path, start, columns);
    const cached = cache.get(key);
    if (cached) {
      cache.delete(key);
      cache.set(key, cached);
      return cached.promise;
    }
    if (previous) return Promise.resolve(previous);
    const controller = new AbortController();
    const request: BlockRequest = { groupPath: path, range: [start, start + blockSize], columns, query, signal: controller.signal };
    function check() {
      if (controller.signal.aborted) throw new Error('Server row query was superseded');
    }
    const block: Block = {
      controller,
      promise: Promise.resolve().then(() => {
        check();
        return fetch(request);
      }).then(result => {
        check();
        validate?.(result, request);
        block.result = result;
        settled++;
        trim();
        onTotal?.(path, result.total);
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
    return block.promise;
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
    return {
      length,
      async read(start, end, columns) {
        if (epoch !== version) throw new Error('Server row source was superseded');
        const blockStart = Math.floor(start / blockSize) * blockSize;
        const pending: Promise<BlockResult<T>>[] = [];
        for (let index = blockStart; index < Math.min(end, length); index += blockSize) {
          pending.push(cache.read(groupPath, index, columns));
        }
        const data = await Promise.all(pending);
        return data.flatMap(({ rows }, index) => {
          const offset = blockStart + index * blockSize;
          return rows.slice(Math.max(0, start - offset), Math.max(0, end - offset));
        }).map(value => ({ id: id(value), value }));
      },
    };
  }

  return { source, invalidate, dispose: () => invalidate({}) };
}
