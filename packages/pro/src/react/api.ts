import { createContext, useContext } from 'react';
import type { GridHandle } from '@opengrid-ui/core';
import type { GridQuery } from '../query/contract';

export interface OpenGridApi<T> {
  query: GridQuery;
  refresh(): void;
  scrollToRow(index: number): void;
  getTable(): GridHandle<T>['table'] | undefined;
}

export const OpenGridContext = createContext<OpenGridApi<unknown> | null>(null);

export function useOpenGrid<T = unknown>(): OpenGridApi<T> {
  const value = useContext(OpenGridContext);
  if (!value) throw new Error('useOpenGrid must be called inside a ProGrid slot or renderer');
  return value as unknown as OpenGridApi<T>;
}
