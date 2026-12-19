import { describe, expect, it } from 'vitest';
import { initialLoading, preflightOneShot } from './rich-select-logic';

// Round-18 seam: RichSelectEditor ignores the async flag on a plain select,
// so preflightOneShot must apply the same gating — a select's function source
// runs the open preflight even when the compat seam stamped async: true.
describe('preflightOneShot plain-select async gating', () => {
  it('refuses a throwing function source on a select despite the async flag', () => {
    const source = () => { throw new Error('boom'); };
    expect(preflightOneShot({ type: 'select', async: true, values: source }, {}))
      .toEqual({ kind: 'refuse' });
  });

  it('carries a pending select promise through the Loading gate despite the async flag', async () => {
    const delayed = new Promise<string[]>((resolve) => setTimeout(() => resolve(['SlowA']), 10));
    const pre = preflightOneShot({ type: 'select', async: true, values: () => delayed }, {});
    expect(pre.kind).toBe('pending');
    if (pre.kind !== 'pending') return;
    await Promise.resolve();
    expect(initialLoading(pre.source)).toBe(true);
    await delayed;
    expect(initialLoading(pre.source)).toBe(false);
    await expect(pre.source).resolves.toEqual(['SlowA']);
  });

  it('resolves a synchronous select callback normally despite the async flag', () => {
    const calls: unknown[] = [];
    const row = { id: 2 };
    const source = (givenRow: { id: number }, search: string) => {
      calls.push([givenRow, search]);
      return ['a', 'b'];
    };
    expect(preflightOneShot({ type: 'select', async: true, values: source }, row))
      .toEqual({ kind: 'ready', options: ['a', 'b'] });
    expect(calls).toEqual([[row, '']]);
  });

  it('still skips a flagged rich-select editor and a flag-only legacy descriptor', () => {
    expect(preflightOneShot({ type: 'rich-select', async: true, values: () => ['a'] }, {}))
      .toEqual({ kind: 'skip' });
    expect(preflightOneShot({ async: true, values: () => ['a'] }, {}))
      .toEqual({ kind: 'skip' });
  });
});
