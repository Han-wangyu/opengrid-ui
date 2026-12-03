import { expect, it } from 'vitest';
import { columnRanks, mergeHeaderOrder } from './column-order';

const columns = [
  { id: 'key' },
  { id: 'finance', columns: [{ id: 'amount' }, { id: 'fee', hidden: true }, { id: 'currency' }] },
  { id: 'private', columns: [{ id: 'internal', hidden: true }] },
  { id: 'operations', columns: [{ id: 'status' }, { id: 'region' }] },
];

it('retains hidden positions within moved groups and preserves fully hidden groups', () => {
  const header = ['__og_selection', 'key', 'operations', 'region', 'status', 'finance', 'currency', 'amount'];
  expect(mergeHeaderOrder(columns, [], header)).toEqual([
    'key', 'region', 'status', 'internal', 'currency', 'fee', 'amount',
  ]);
  expect(mergeHeaderOrder(columns, ['fee', 'amount', 'currency'], header)).toEqual([
    'key', 'region', 'status', 'internal', 'fee', 'currency', 'amount',
  ]);
});

it('ranks explicit group preferences while retaining missing leaf defaults', () => {
  const ranks = columnRanks(columns, ['operations', 'fee', 'fee', 'unknown']);
  expect(ranks.get('operations')).toBe(0);
  expect(ranks.get('fee')).toBe(1);
  expect(ranks.get('amount')).toBeGreaterThan(ranks.get('key')!);
  expect(mergeHeaderOrder([], [], [])).toEqual([]);
});
