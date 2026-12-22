import { describe, expect, it } from 'vitest';
import { nextRowOrdinal, rowOrdinalOf } from './row-cell-focus';

const lengths = { top: 1, body: 2, bottom: 1 };

describe('rowOrdinalOf', () => {
  it('resolves body and pinned rows in their own containers', () => {
    expect(rowOrdinalOf({ rowIndex: 1 }, lengths)).toEqual({ container: 'body', index: 1 });
    expect(rowOrdinalOf({ rowIndex: 0, rowPinned: 'top' }, lengths)).toEqual({ container: 'top', index: 0 });
    expect(rowOrdinalOf({ rowIndex: 0, rowPinned: 'bottom' }, lengths)).toEqual({ container: 'bottom', index: 0 });
    expect(rowOrdinalOf({ rowIndex: 2 }, lengths)).toBeUndefined();
    expect(rowOrdinalOf({ rowIndex: 1, rowPinned: 'top' }, lengths)).toBeUndefined();
  });
});

describe('nextRowOrdinal', () => {
  it('advances within a pane and crosses pinned boundaries in visual order', () => {
    expect(nextRowOrdinal({ container: 'top', index: 0 }, 1, lengths)).toEqual({ container: 'body', index: 0 });
    expect(nextRowOrdinal({ container: 'body', index: 1 }, 1, lengths)).toEqual({ container: 'bottom', index: 0 });
    expect(nextRowOrdinal({ container: 'bottom', index: 0 }, 1, lengths)).toBeUndefined();
    expect(nextRowOrdinal({ container: 'bottom', index: 0 }, -1, lengths)).toEqual({ container: 'body', index: 1 });
    expect(nextRowOrdinal({ container: 'body', index: 0 }, -1, lengths)).toEqual({ container: 'top', index: 0 });
    expect(nextRowOrdinal({ container: 'top', index: 0 }, -1, lengths)).toBeUndefined();
    expect(nextRowOrdinal({ container: 'body', index: 0 }, 1, lengths)).toEqual({ container: 'body', index: 1 });
  });

  it('skips empty panes in both directions', () => {
    const emptyBody = { top: 1, body: 0, bottom: 1 };
    expect(nextRowOrdinal({ container: 'top', index: 0 }, 1, emptyBody)).toEqual({ container: 'bottom', index: 0 });
    expect(nextRowOrdinal({ container: 'bottom', index: 0 }, -1, emptyBody)).toEqual({ container: 'top', index: 0 });
  });
});
