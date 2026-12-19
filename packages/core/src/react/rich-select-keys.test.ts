import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { handleRichKeyDown } from './rich-select-keys';
import { highlightIsVisible } from './rich-select-logic';
import type { TypeAheadState } from './rich-select-logic';

type Ctx = Parameters<typeof handleRichKeyDown>[1];

function makeEvent(key: string): ReactKeyboardEvent {
  return {
    key,
    keyCode: key === 'Enter' ? 13 : 0,
    stopPropagation: vi.fn(),
    preventDefault: vi.fn(),
    nativeEvent: { isComposing: false },
  } as unknown as ReactKeyboardEvent;
}

function makeCtx(overrides: Partial<Ctx>): Ctx {
  const noop = vi.fn();
  return {
    open: true,
    plain: false,
    typing: false,
    async: false,
    canCollapse: true,
    loading: false,
    options: ['Alpha', 'Beta'],
    highlight: 0,
    value: undefined,
    itemHeight: 24,
    listRef: { current: null },
    fieldRef: { current: null },
    typeAheadRef: { current: { text: '', at: 0 } as TypeAheadState },
    composingRef: { current: false },
    endedRef: { current: false },
    setOpen: noop,
    setHighlight: noop,
    queuePendingChar: noop,
    voidPendingSeed: noop,
    finish: noop,
    commitHighlight: noop,
    cancel: noop,
    ...overrides,
  };
}

describe('handleRichKeyDown Enter while a non-typing list loads', () => {
  it('ignores Enter while pending so the opened editor stays open', () => {
    const commitHighlight = vi.fn();
    const finish = vi.fn();
    handleRichKeyDown(makeEvent('Enter'), makeCtx({ loading: true, commitHighlight, finish }));
    expect(commitHighlight).not.toHaveBeenCalled();
    expect(finish).not.toHaveBeenCalled();
  });

  it('still commits Enter in the loading phase for the typing async picker', () => {
    const commitHighlight = vi.fn();
    handleRichKeyDown(makeEvent('Enter'),
      makeCtx({ loading: true, typing: true, async: true, commitHighlight }));
    expect(commitHighlight).toHaveBeenCalledOnce();
  });

  it('also swallows Enter for a typing one-shot picker while its list loads', () => {
    const commitHighlight = vi.fn();
    const finish = vi.fn();
    handleRichKeyDown(makeEvent('Enter'),
      makeCtx({ loading: true, typing: true, async: false, commitHighlight, finish }));
    expect(commitHighlight).not.toHaveBeenCalled();
    expect(finish).not.toHaveBeenCalled();
  });

  it('commits Enter normally once the list settled', () => {
    const commitHighlight = vi.fn();
    handleRichKeyDown(makeEvent('Enter'), makeCtx({ loading: false, commitHighlight }));
    expect(commitHighlight).toHaveBeenCalledOnce();
  });

  it('commits the opened value on Enter while collapsed', () => {
    const finish = vi.fn();
    const value = 'Beta';
    handleRichKeyDown(makeEvent('Enter'), makeCtx({ open: false, value, finish }));
    expect(finish).toHaveBeenCalledWith(value);
  });
});

describe('handleRichKeyDown Escape visibility rule', () => {
  it('collapses once while the loading status is visible, then cancels', () => {
    const setOpen = vi.fn();
    const cancel = vi.fn();
    const ctx = makeCtx({ loading: true, canCollapse: true, setOpen, cancel });
    handleRichKeyDown(makeEvent('Escape'), ctx);
    expect(setOpen).toHaveBeenCalledWith(false);
    expect(cancel).not.toHaveBeenCalled();
    handleRichKeyDown(makeEvent('Escape'), { ...ctx, open: false });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('cancels directly when the empty popup has no visible content', () => {
    const setOpen = vi.fn();
    const cancel = vi.fn();
    handleRichKeyDown(makeEvent('Escape'),
      makeCtx({ loading: false, canCollapse: false, setOpen, cancel }));
    expect(setOpen).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('voids queued keys and the char seed when collapsing while Loading', () => {
    const voidPendingSeed = vi.fn();
    handleRichKeyDown(makeEvent('Escape'), makeCtx({ loading: true, voidPendingSeed }));
    expect(voidPendingSeed).toHaveBeenCalledOnce();
  });

  it('does not void anything when collapsing a settled list', () => {
    const voidPendingSeed = vi.fn();
    handleRichKeyDown(makeEvent('Escape'), makeCtx({ loading: false, voidPendingSeed }));
    expect(voidPendingSeed).not.toHaveBeenCalled();
  });
});

describe('handleRichKeyDown printable keys while a one-shot list loads', () => {
  it('queues blind keys without touching the shared type-ahead buffer or highlight', () => {
    const queuePendingChar = vi.fn();
    const setHighlight = vi.fn();
    const typeAheadRef = { current: { text: '', at: 0 } as TypeAheadState };
    handleRichKeyDown(makeEvent('b'), makeCtx({
      loading: true, options: [], highlight: -1, queuePendingChar, setHighlight, typeAheadRef,
    }));
    expect(queuePendingChar).toHaveBeenCalledOnce();
    expect(queuePendingChar).toHaveBeenCalledWith('b');
    expect(setHighlight).not.toHaveBeenCalled();
    expect(typeAheadRef.current).toEqual({ text: '', at: 0 });
  });

  it('runs the normal type-ahead search once the list settled', () => {
    const queuePendingChar = vi.fn();
    const setHighlight = vi.fn();
    handleRichKeyDown(makeEvent('b'), makeCtx({
      loading: false, options: ['Alpha', 'Beta'], highlight: 0, queuePendingChar, setHighlight,
    }));
    expect(queuePendingChar).not.toHaveBeenCalled();
    expect(setHighlight).toHaveBeenCalledOnce();
  });

  it('queues a blind key typed while collapsed and Loading without reopening', () => {
    const queuePendingChar = vi.fn();
    const setOpen = vi.fn();
    handleRichKeyDown(makeEvent('s'), makeCtx({
      open: false, plain: false, loading: true, options: [], highlight: -1,
      queuePendingChar, setOpen,
    }));
    expect(queuePendingChar).toHaveBeenCalledWith('s');
    expect(setOpen).not.toHaveBeenCalled();
  });

  it('reopens a collapsed plain picker and still queues the Loading key', () => {
    const queuePendingChar = vi.fn();
    const setOpen = vi.fn();
    const setHighlight = vi.fn();
    handleRichKeyDown(makeEvent('s'), makeCtx({
      open: false, plain: true, loading: true, options: [], highlight: -1,
      queuePendingChar, setOpen, setHighlight,
    }));
    expect(setHighlight).toHaveBeenCalledOnce();
    expect(setOpen).toHaveBeenCalledWith(true);
    expect(queuePendingChar).toHaveBeenCalledWith('s');
  });

  it('drops hidden type-ahead on a collapsed picker after the list settled', () => {
    const queuePendingChar = vi.fn();
    const setOpen = vi.fn();
    handleRichKeyDown(makeEvent('s'), makeCtx({
      open: false, plain: false, loading: false, options: ['Alpha'],
      queuePendingChar, setOpen,
    }));
    expect(queuePendingChar).not.toHaveBeenCalled();
    expect(setOpen).not.toHaveBeenCalled();
  });
});

describe('highlightIsVisible', () => {
  const v = (index: number, scrollTop: number) => highlightIsVisible(index, scrollTop, 30, 120, 10);
  it('keeps a partially visible row and clears once it fully leaves the viewport', () => {
    expect([v(-1, 0), v(0, 0), v(0, 29), v(0, 30)]).toEqual([false, true, true, false]);
  });
  it('tracks the bottom edge, empty lists, and sub-row viewports', () => {
    expect([v(9, 150), v(9, 151), highlightIsVisible(0, 0, 30, 20, 10), highlightIsVisible(0, 0, 30, 120, 0)])
      .toEqual([false, true, true, false]);
  });
  it('rejects out-of-range indexes and zero-height viewports', () => {
    expect([
      highlightIsVisible(5, 100, 30, 120, 5),
      highlightIsVisible(10, 0, 30, 120, 5),
      highlightIsVisible(0, 10, 30, 0, 10),
      highlightIsVisible(0, 0, 30, -5, 10),
    ]).toEqual([false, false, false, false]);
  });
});

describe('handleRichKeyDown scroll-sync signal', () => {
  it('returns true for every selection-moving key', () => {
    expect(handleRichKeyDown(makeEvent('ArrowDown'), makeCtx({}))).toBe(true);
    expect(handleRichKeyDown(makeEvent('ArrowUp'), makeCtx({}))).toBe(true);
    expect(handleRichKeyDown(makeEvent('PageDown'), makeCtx({}))).toBe(true);
    expect(handleRichKeyDown(makeEvent('PageUp'), makeCtx({}))).toBe(true);
    expect(handleRichKeyDown(makeEvent('Home'), makeCtx({}))).toBe(true);
    expect(handleRichKeyDown(makeEvent('End'), makeCtx({}))).toBe(true);
    expect(handleRichKeyDown(makeEvent('b'), makeCtx({}))).toBe(true);
    expect(handleRichKeyDown(makeEvent('ArrowDown'), makeCtx({ open: false }))).toBe(true);
    expect(handleRichKeyDown(makeEvent(' '), makeCtx({ plain: true, open: false }))).toBe(true);
  });

  it('returns false for modifier, caret, commit and no-match keys', () => {
    expect(handleRichKeyDown(makeEvent('Shift'), makeCtx({}))).toBe(false);
    expect(handleRichKeyDown(makeEvent('ArrowLeft'), makeCtx({}))).toBe(false);
    expect(handleRichKeyDown(makeEvent('Home'), makeCtx({ typing: true }))).toBe(false);
    expect(handleRichKeyDown(makeEvent('End'), makeCtx({ typing: true }))).toBe(false);
    expect(handleRichKeyDown(makeEvent(' '), makeCtx({}))).toBe(false);
    expect(handleRichKeyDown(makeEvent('z'), makeCtx({}))).toBe(false);
    expect(handleRichKeyDown(makeEvent('Escape'), makeCtx({}))).toBe(false);
    expect(handleRichKeyDown(makeEvent('Enter'), makeCtx({}))).toBe(false);
    expect(handleRichKeyDown(makeEvent('Tab'), makeCtx({}))).toBe(false);
  });

  it('returns false while Loading, collapsed-settled, or in typing/async modes', () => {
    expect(handleRichKeyDown(makeEvent('b'), makeCtx({ loading: true, options: [], highlight: -1 }))).toBe(false);
    expect(handleRichKeyDown(makeEvent('s'), makeCtx({ open: false, loading: false, options: ['Alpha'] }))).toBe(false);
    expect(handleRichKeyDown(makeEvent('b'), makeCtx({ typing: true }))).toBe(false);
    expect(handleRichKeyDown(makeEvent('b'), makeCtx({ async: true }))).toBe(false);
  });

  it('reports the collapsed reopen contract per picker flavor', () => {
    expect(handleRichKeyDown(makeEvent('ArrowUp'), makeCtx({ open: false }))).toBe(false);
    expect(handleRichKeyDown(makeEvent('ArrowUp'), makeCtx({ open: false, plain: true }))).toBe(true);
    expect(handleRichKeyDown(makeEvent('Enter'), makeCtx({ open: false, plain: true }))).toBe(true);
    expect(handleRichKeyDown(makeEvent(' '), makeCtx({ open: false, plain: true }))).toBe(true);
    const setHighlight = vi.fn();
    handleRichKeyDown(makeEvent('Enter'), makeCtx({ open: false, plain: true, setHighlight }));
    expect(setHighlight).toHaveBeenCalledOnce();
  });

  it('cycles a collapsed plain reopen type-ahead from the seeded index, not the stale highlight', () => {
    const options = ['Apple', 'Apricot', 'Avocado', 'Banana'];
    const setHighlight = vi.fn();
    const setOpen = vi.fn();
    const ret = handleRichKeyDown(makeEvent('a'), makeCtx({
      open: false, plain: true, options, highlight: 2, value: 'Apple', setHighlight, setOpen,
    }));
    expect(ret).toBe(true);
    expect(setOpen).toHaveBeenCalledWith(true);
    expect(setHighlight).toHaveBeenLastCalledWith(1);
  });

  it('reports true on a collapsed plain reopen even when the type-ahead misses', () => {
    const setHighlight = vi.fn();
    const ret = handleRichKeyDown(makeEvent('z'), makeCtx({
      open: false, plain: true, options: ['Apple', 'Apricot'], highlight: 1, value: 'Apple', setHighlight,
    }));
    expect(ret).toBe(true);
    expect(setHighlight).toHaveBeenCalledOnce();
    expect(setHighlight).toHaveBeenCalledWith(0);
  });

  it('queues a blind key on a collapsed plain picker while its list is still loading', () => {
    const queuePendingChar = vi.fn();
    const ret = handleRichKeyDown(makeEvent('b'), makeCtx({
      open: false, plain: true, loading: true, options: [], highlight: -1, queuePendingChar,
    }));
    expect(ret).toBe(true);
    expect(queuePendingChar).toHaveBeenCalledWith('b');
  });
});

describe('handleRichKeyDown Tab commit flavor', () => {
  it('an expanded plain picker stops on the opened value instead of committing the highlight', () => {
    const finish = vi.fn();
    const commitHighlight = vi.fn();
    const ret = handleRichKeyDown(makeEvent('Tab'), makeCtx({
      plain: true, open: true, highlight: 3, value: 'Alpha', finish, commitHighlight,
    }));
    expect(ret).toBe(false);
    expect(finish).toHaveBeenCalledOnce();
    expect(finish).toHaveBeenCalledWith('Alpha');
    expect(commitHighlight).not.toHaveBeenCalled();
  });

  it('an expanded rich picker still commits the parked highlight on Tab', () => {
    const finish = vi.fn();
    const commitHighlight = vi.fn();
    const ret = handleRichKeyDown(makeEvent('Tab'), makeCtx({
      plain: false, open: true, finish, commitHighlight,
    }));
    expect(ret).toBe(false);
    expect(commitHighlight).toHaveBeenCalledOnce();
    expect(finish).not.toHaveBeenCalled();
  });

  it('a collapsed picker of either flavor leaves Tab to native focus movement', () => {
    const finish = vi.fn();
    const commitHighlight = vi.fn();
    for (const plain of [false, true]) {
      expect(handleRichKeyDown(makeEvent('Tab'), makeCtx({
        plain, open: false, finish, commitHighlight,
      }))).toBe(false);
    }
    expect(finish).not.toHaveBeenCalled();
    expect(commitHighlight).not.toHaveBeenCalled();
  });
});
