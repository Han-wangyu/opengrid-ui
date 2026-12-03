import type { Pagination, QueryResult } from '../query/contract';
import type { LocalPlan, LocalValue } from '../query/local-plan';

export type LocalValues = readonly LocalValue[] | Float64Array;

export interface LocalRequest {
  id: number;
  length: number;
  plan: LocalPlan;
  pagination: Pagination;
  columns: readonly (readonly [key: string, values: LocalValues])[];
}

export interface LocalReply extends QueryResult<number> {
  id: number;
}
