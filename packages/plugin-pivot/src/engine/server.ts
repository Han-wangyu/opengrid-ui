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

export function createServerRows<T>({ fetch, id, blockSize = 100, maxBlocks = 32, onTotal }: ServerOptions<T>) {
  if (!Number.isInteger(blockSize) || blockSize < 1 || !Number.isInteger(maxBlocks) || maxBlocks < 1) {
    throw new Error('Positive block size and cache limit are required');
  }
  interface Block {
    promise: Promise<BlockResult<T>>;
    controller: AbortController;
    settled: boolean;
  }
  const cache = new Map<string, Block>();
  let version = 0;
  let query: ServerQuery = {};
  function invalidate(next = query) {
    version++;
    query = next;
    for (const block of cache.values()) block.controller.abort();
    cache.clear();
  }

  function fetchBlock(groupPath: readonly CellValue[], start: number, columns: readonly string[]) {
    const key = JSON.stringify([groupPath, start, columns]);
    const cached = cache.get(key);
    if (cached) {
      cache.delete(key);
      cache.set(key, cached);
      return cached.promise;
    }
    const epoch = version;
    const controller = new AbortController();
    const options: BlockRequest = { groupPath, range: [start, start + blockSize], columns, query, signal: controller.signal };
    const block: Block = {
      controller, settled: false, promise: Promise.resolve().then(() => fetch(options)).then(result => {
        if (version !== epoch) throw new Error('Server row query was superseded');
        block.settled = true;
        onTotal?.(groupPath, result.total);
        for (const [key, current] of cache) {
          if (cache.size <= maxBlocks) break;
          if (current.settled && current !== block) cache.delete(key);
        }
        return result;
      }).catch(error => {
        if (cache.get(key) === block) cache.delete(key);
        throw error;
      }),
    };
    cache.set(key, block);
    return block.promise;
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
          pending.push(fetchBlock(groupPath, index, columns));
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
