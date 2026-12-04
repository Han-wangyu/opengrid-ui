import { useEffect, useMemo } from 'react';
import { useSyncExternalStore } from 'use-sync-external-store/shim';
import { createServerTree } from '../engine/server-tree';
import type { ServerTreeOptions } from '../engine/server-tree';
import type { ServerQuery } from '../engine/server';

const emptyQuery: ServerQuery = {};

export function useServerTree<T>({ id, group, fetch, blockSize, maxBlocks }: ServerTreeOptions<T>, query: ServerQuery = emptyQuery) {
  const key = JSON.stringify(query);
  const model = useMemo(() => createServerTree({
    id, group, fetch, ...(blockSize !== undefined && { blockSize }), ...(maxBlocks !== undefined && { maxBlocks }),
  }, query), [id, group, fetch, blockSize, maxBlocks, key]);
  useEffect(() => () => model.dispose(), [model]);

  const snapshot = useSyncExternalStore(model.subscribe, model.getSnapshot, model.getSnapshot);
  return { ...snapshot, retry: model.retry, refresh: model.refresh };
}
