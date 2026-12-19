import { describe, expect, it } from 'vitest';
import {
  ASYNC_SEARCH_DEBOUNCE_MS,
  DEFAULT_OPTION_HEIGHT,
  TYPE_AHEAD_TIMEOUT_MS,
  clampScrollTop,
  findOptionIndex,
  foldOptionText,
  fuzzySuggestionIndex,
  highlightPick,
  initialLoading,
  moveHighlight,
  optionLabel,
  pageHighlight,
  preflightOneShot,
  replayPendingTypeAhead,
  seedHighlight,
  typeAhead,
  virtualWindow,
} from './rich-select-logic';

const COUNTRIES = ['Argentina', 'Brazil', 'Canada', 'Cuba', 'Japan'];
const FRUITS = [
  'Apple', 'Apricot', 'Avocado', 'Banana', 'Blackberry', 'Blueberry', 'Cherry',
  'Date', 'Fig', 'Grape', 'Kiwi', 'Lemon', 'Lime', 'Mango', 'Melon', 'Orange',
  'Peach', 'Pear', 'Plum', 'Strawberry',
];
const t0 = 10_000;

describe('foldOptionText', () => {
  it('strips NFD combining marks and lower-cases locale-aware', () => {
    expect(foldOptionText('Çuba')).toBe('cuba');
    expect(foldOptionText('Ångström')).toBe('angstrom');
    expect(foldOptionText('GERMANY')).toBe('germany');
  });

  it('leaves plain ascii unchanged', () => {
    expect(foldOptionText('japan')).toBe('japan');
  });
});

describe('optionLabel', () => {
  it('renders null and undefined as an empty string and other values via String', () => {
    expect(optionLabel(null)).toBe('');
    expect(optionLabel(undefined)).toBe('');
    expect(optionLabel(3)).toBe('3');
    expect(optionLabel('Brazil')).toBe('Brazil');
  });
});

describe('findOptionIndex', () => {
  it('uses strict type-preserving equality', () => {
    expect(findOptionIndex([1, 2, 3], 2)).toBe(1);
    expect(findOptionIndex([1, 2, 3], '2' as unknown as number)).toBe(-1);
    expect(findOptionIndex(COUNTRIES, 'Canada')).toBe(2);
  });

  it('returns -1 for unmatched and out-of-list values', () => {
    expect(findOptionIndex(COUNTRIES, 'Atlantis')).toBe(-1);
    expect(findOptionIndex([], 'Brazil')).toBe(-1);
  });

  it('finds an explicit null option instead of special-casing it', () => {
    expect(findOptionIndex(['Red', null, 'Blue'], null)).toBe(1);
  });

  it('never matches a missing field, even against a null option', () => {
    expect(findOptionIndex(['Red', null, 'Blue'], undefined)).toBe(-1);
  });
});

describe('seedHighlight', () => {
  it('parks on the current value, else the first option, else -1', () => {
    expect(seedHighlight(COUNTRIES, 'Cuba')).toBe(3);
    expect(seedHighlight(COUNTRIES, 'Atlantis')).toBe(0);
    expect(seedHighlight(COUNTRIES, null)).toBe(0);
    expect(seedHighlight([], 'Brazil')).toBe(-1);
  });

  it('seeds a null value onto an explicit null option', () => {
    expect(seedHighlight(['Red', null, 'Blue'], null)).toBe(1);
  });

  it('seeds a missing field as null for the lookup, then falls back to row 0', () => {
    expect(seedHighlight(['Red', null, 'Blue'], undefined)).toBe(1);
    expect(seedHighlight(['Red', 'Blue'], undefined)).toBe(0);
    expect(seedHighlight([], undefined)).toBe(-1);
  });
});

describe('highlightPick', () => {
  it('returns the parked option including an explicit null', () => {
    expect(highlightPick(['Red', null, 'Blue'], 1, 'Red')).toBeNull();
    expect(highlightPick(['Red', null, 'Blue'], 0, null)).toBe('Red');
  });

  it('preserves numeric option values without coercion', () => {
    expect(highlightPick([1, 2, 3], 2, 1)).toBe(3);
  });

  it('falls back to the opened value only when no highlight is parked', () => {
    expect(highlightPick(['Red', 'Blue'], -1, 'Blue')).toBe('Blue');
    expect(highlightPick(['Red', 'Blue'], 5, 'Red')).toBe('Red');
    expect(highlightPick([], -1, null)).toBeNull();
    expect(highlightPick([], -1, undefined)).toBeUndefined();
  });
});

describe('fuzzySuggestionIndex', () => {
  it.each([
    ['e', 11],
    ['p', 16],
    ['z', -1],
    ['ze', 17],
    ['za', 7],
    ['zb', 3],
    ['pea', 16],
    ['pear', 17],
    ['ap', 0],
    ['xx', -1],
    ['b', 3],
    ['bb', 3],
    ['B', 3],
    ['bl', 4],
    ['Zebra', 17],
    ['qqqqq', -1],
    ['c', 6],
  ])('maps %j on the fruit list to index %i', (input, expected) => {
    expect(fuzzySuggestionIndex(FRUITS, input)).toBe(expected);
  });

  it('clears the highlight for an empty query and never filters the list', () => {
    expect(fuzzySuggestionIndex(FRUITS, '')).toBe(-1);
  });

  it('scores case-insensitive prefixes at zero and keeps the earliest tie', () => {
    expect(fuzzySuggestionIndex(FRUITS, 'APPLE')).toBe(0);
    expect(fuzzySuggestionIndex(['Melon', 'Mango', 'Mandarin'], 'man')).toBe(1);
  });
});

describe('typeAhead', () => {
  it('prefix-matches the first hit from the top on a fresh window', () => {
    const { index, state } = typeAhead(COUNTRIES, -1, { text: '', at: 0 }, 'c', t0);
    expect(index).toBe(2);
    expect(state).toEqual({ text: 'c', at: t0 });
  });

  it('cycles repeated same characters across matching options', () => {
    let r = typeAhead(COUNTRIES, -1, { text: '', at: 0 }, 'c', t0);
    expect(r.index).toBe(2);
    r = typeAhead(COUNTRIES, r.index, r.state, 'c', t0 + 100);
    expect(r.index).toBe(3);
    r = typeAhead(COUNTRIES, r.index, r.state, 'c', t0 + 200);
    expect(r.index).toBe(2);
  });

  it('accumulates multi-character prefixes inside the 1s window', () => {
    let r = typeAhead(COUNTRIES, -1, { text: '', at: 0 }, 'j', t0);
    r = typeAhead(COUNTRIES, r.index, r.state, 'a', t0 + 100);
    expect(r.index).toBe(4);
    expect(r.state.text).toBe('ja');
  });

  it('restarts the buffer after the window expires', () => {
    const stale = { text: 'ja', at: t0 };
    const r = typeAhead(COUNTRIES, 4, stale, 'c', t0 + TYPE_AHEAD_TIMEOUT_MS + 1);
    expect(r.index).toBe(2);
    expect(r.state.text).toBe('c');
  });

  it('keeps the highlight on no match but still records the typed buffer', () => {
    const r = typeAhead(COUNTRIES, 1, { text: '', at: 0 }, 'z', t0);
    expect(r.index).toBe(-1);
    expect(r.state).toEqual({ text: 'z', at: t0 });
  });

  it('ignores folding-to-empty characters without touching state', () => {
    const state = { text: 'c', at: t0 };
    const r = typeAhead(COUNTRIES, 2, state, '̧', t0 + 50);
    expect(r.index).toBe(2);
    expect(r.state).toBe(state);
  });

  it('matches folded input against folded option text', () => {
    const accented = ['Çuba', 'Czechia'];
    const r = typeAhead(accented, -1, { text: '', at: 0 }, 'ç', t0);
    expect(r.index).toBe(0);
  });
});

describe('replayPendingTypeAhead', () => {
  const list = ['Alpha', 'Beta', 'SlowA', 'SlowB'];
  it('walks queued keys in arrival order with cycling and no-match retention', () => {
    expect(replayPendingTypeAhead(list, 0, ['b']).index).toBe(1);
    expect(replayPendingTypeAhead(list, 0, ['s', 's']).index).toBe(3);
    expect(replayPendingTypeAhead(list, 0, ['s', 'l', 'o']).index).toBe(2);
    expect(replayPendingTypeAhead(list, 0, ['B']).index).toBe(1);
    expect(replayPendingTypeAhead(list, 0, ['z']).index).toBe(0);
    expect(replayPendingTypeAhead([], -1, ['b']).index).toBe(-1);
    expect(replayPendingTypeAhead(list, 0, []).index).toBe(0);
    // A char-seeded open's buffer continues into the queued sequence.
    const seeded = replayPendingTypeAhead(list, 1, ['s'], { text: 'b', at: Date.now() });
    expect(seeded.index).toBe(1);
    expect(seeded.state.text).toBe('bs');
  });
});

describe('moveHighlight', () => {
  it('clamps at both ends without wrapping; no highlight parks on the first option', () => {
    expect(moveHighlight(0, 'ArrowUp', 5)).toBe(0);
    expect(moveHighlight(4, 'ArrowDown', 5)).toBe(4);
    expect(moveHighlight(2, 'ArrowDown', 5)).toBe(3);
    expect(moveHighlight(2, 'ArrowUp', 5)).toBe(1);
    expect(moveHighlight(-1, 'ArrowDown', 5)).toBe(0);
    expect(moveHighlight(-1, 'ArrowUp', 5)).toBe(0);
  });

  it('stays at -1 on an empty list', () => {
    expect([moveHighlight(-1, 'ArrowDown', 0), moveHighlight(-1, 'ArrowUp', 0)]).toEqual([-1, -1]);
  });
});

describe('pageHighlight', () => {
  it('jumps Home and End to the list bounds', () => {
    expect(pageHighlight(3, 'Home', 10, 4)).toBe(0);
    expect(pageHighlight(3, 'End', 10, 4)).toBe(9);
  });

  it('pages by the visible option count and clamps to the bounds', () => {
    expect(pageHighlight(1, 'PageDown', 10, 4)).toBe(5);
    expect(pageHighlight(8, 'PageDown', 10, 4)).toBe(9);
    expect(pageHighlight(1, 'PageUp', 10, 4)).toBe(0);
    expect(pageHighlight(2, 'PageUp', 10, 4)).toBe(0);
  });

  it('from no highlight pages by the visible count; an empty list stays at -1', () => {
    expect([pageHighlight(-1, 'PageDown', 10, 4), pageHighlight(-1, 'PageUp', 10, 4),
      pageHighlight(-1, 'Home', 10, 4), pageHighlight(-1, 'End', 10, 4)]).toEqual([3, 0, 0, 9]);
    expect([pageHighlight(2, 'PageDown', 0, 4), pageHighlight(0, 'PageUp', 0, 4), pageHighlight(0, 'PageDown', 5, 0), pageHighlight(0, 'PageUp', 5, 0), pageHighlight(-1, 'PageDown', 10, 0), pageHighlight(-1, 'PageUp', 10, 0)]).toEqual([-1, -1, 0, 0, -1, 0]);
  });
});

describe('virtualWindow', () => {
  it('covers visible rows plus overscan, clamps both ends, and empties on bad input', () => {
    expect(virtualWindow(0, 100, 25, 20)).toEqual({ start: 0, end: 6 });
    expect(virtualWindow(500, 100, 25, 40)).toEqual({ start: 18, end: 26 });
    const head = virtualWindow(0, 100, 25, 40);
    expect(head.start).toBe(0);
    const tail = virtualWindow(975, 100, 25, 40);
    expect(tail.end).toBe(40);
    expect(virtualWindow(0, 100, 25, 0)).toEqual({ start: 0, end: 0 });
    expect(virtualWindow(0, 100, 0, 10)).toEqual({ start: 0, end: 0 });
  });
});

describe('clampScrollTop', () => {
  it('bounds scrolling between zero and the overflow tail, never negative', () => {
    expect(clampScrollTop(-50, 25, 10, 100)).toBe(0);
    expect(clampScrollTop(999, 25, 10, 100)).toBe(150);
    expect(clampScrollTop(80, 25, 10, 100)).toBe(80);
    expect(clampScrollTop(40, 25, 4, 200)).toBe(0);
  });
});

describe('rich-select timing and sizing constants', () => {
  it('matches the probed v37 Quartz values', () => {
    expect([DEFAULT_OPTION_HEIGHT, TYPE_AHEAD_TIMEOUT_MS, ASYNC_SEARCH_DEBOUNCE_MS])
      .toEqual([24, 1000, 300]);
  });
});

describe('preflightOneShot', () => {
  it('skips async editors, static arrays and missing descriptors', () => {
    expect(preflightOneShot({ async: true, values: () => ['a'] }, {})).toEqual({ kind: 'skip' });
    expect(preflightOneShot({ values: ['a', 'b'] }, {})).toEqual({ kind: 'skip' });
    expect(preflightOneShot(undefined, {})).toEqual({ kind: 'skip' });
  });

  it('carries a one-shot promise as a pending source without a second call', async () => {
    const calls: unknown[] = [];
    const row = { id: 7 };
    const source = (givenRow: { id: number }, search: string) => {
      calls.push([givenRow, search]);
      return Promise.resolve(['a', 'b']);
    };
    const preflight = preflightOneShot({ values: source }, row);
    expect(preflight.kind).toBe('pending');
    if (preflight.kind === 'pending') {
      await expect(preflight.source).resolves.toEqual(['a', 'b']);
    }
    expect(calls).toEqual([[row, '']]);
  });

  it('keeps a rejected one-shot promise handled so no unhandled rejection escapes', async () => {
    const failure = new Error('rejected one-shot');
    const preflight = preflightOneShot({ values: () => Promise.reject(failure) }, {});
    expect(preflight.kind).toBe('pending');
    if (preflight.kind === 'pending') {
      await expect(preflight.source).rejects.toThrow('rejected one-shot');
    }
  });

  it('resolves a synchronous one-shot callback exactly once with the row and empty search', () => {
    const calls: unknown[] = [];
    const row = { id: 7 };
    const source = (givenRow: { id: number }, search: string) => {
      calls.push([givenRow, search]);
      return ['a', 'b'];
    };
    expect(preflightOneShot({ values: source }, row)).toEqual({ kind: 'ready', options: ['a', 'b'] });
    expect(calls).toEqual([[row, '']]);
  });

  // Runtime defense for sources that violate the CellValue[] return contract.
  const odd = (values: unknown) => ({ values } as Parameters<typeof preflightOneShot>[0]);

  it('normalizes nullish one-shot results to an empty ready list', () => {
    expect(preflightOneShot(odd(() => null), {})).toEqual({ kind: 'ready', options: [] });
    expect(preflightOneShot(odd(() => undefined), {})).toEqual({ kind: 'ready', options: [] });
  });

  it('refuses when the one-shot callback throws synchronously', () => {
    const source = () => { throw new Error('boom'); };
    expect(preflightOneShot({ values: source }, {})).toEqual({ kind: 'refuse' });
  });

  it('refuses non-array non-thenable results like the reference construction abort', () => {
    expect(preflightOneShot(odd(() => 42), {})).toEqual({ kind: 'refuse' });
    expect(preflightOneShot(odd(() => 'Alpha'), {})).toEqual({ kind: 'refuse' });
    expect(preflightOneShot(odd(() => ({ weight: 1 })), {})).toEqual({ kind: 'refuse' });
  });
  it('gates Loading off for one-shot promises settled inside the first drain', async () => {
    const r = preflightOneShot(odd(() => Promise.resolve(['a'])), {});
    const j = preflightOneShot(odd(() => Promise.reject(new Error('x'))), {});
    await Promise.resolve();
    if (r.kind === 'pending') expect(initialLoading(r.source)).toBe(false);
    if (j.kind === 'pending') expect(initialLoading(j.source)).toBe(false);
    expect(initialLoading(Promise.resolve(['a']))).toBe(false);
  });
  it('gates Loading on while a delayed one-shot promise is pending, then off', async () => {
    const delayed = new Promise<string[]>((resolve) => setTimeout(() => resolve(['a']), 10));
    const p = preflightOneShot(odd(() => delayed), {});
    if (p.kind !== 'pending') return;
    await Promise.resolve();
    expect(initialLoading(p.source)).toBe(true);
    await delayed;
    expect(initialLoading(p.source)).toBe(false);
  });
});
