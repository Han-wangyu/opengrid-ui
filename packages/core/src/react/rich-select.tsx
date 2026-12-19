import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CellValue } from '../engine/protocol';
import type { ColumnEditor } from './types';
import { ASYNC_SEARCH_DEBOUNCE_MS, DEFAULT_LIST_MAX_HEIGHT, DEFAULT_OPTION_HEIGHT, LOADING_TEXT, NO_MATCHES_TEXT, PLACEHOLDER_SEARCH, PLACEHOLDER_SELECT } from './rich-select-logic';
import type { TypeAheadState } from './rich-select-logic';
import {
  clampScrollTop, findOptionIndex, fuzzySuggestionIndex, highlightIsVisible, highlightPick,
  initialLoading, optionLabel, replayPendingTypeAhead, seedHighlight, typeAhead, virtualWindow,
} from './rich-select-logic';
import { handleRichKeyDown } from './rich-select-keys';
import { RichSelectList } from './rich-select-list';

interface RichSelectEditorProps<T> {
  row: T;
  // Undefined means the row has no such field; distinct from an explicit null option through save.
  value: CellValue | undefined;
  initialText?: string;
  // A preflight-resolved one-shot source, carried so it is never invoked twice
  // (a carried promise keeps the same guarantee for async one-shot sources).
  initialOptions?: readonly CellValue[] | Promise<readonly CellValue[]>;
  label: string;
  editor: ColumnEditor<T>;
  save(value: CellValue | undefined): void;
  cancel(): void;
  // Imperative channel for API-driven stops: the current pick, never the box text.
  registerCandidate?(get: () => CellValue | undefined): void | (() => void);
}

interface PopupCoords { left: number; top: number; width: number; }

let nextListId = 0;

export function RichSelectEditor<T>({
  row, value, initialText, initialOptions, label, editor, save, cancel, registerCandidate,
}: RichSelectEditorProps<T>) {
  const plain = editor.type === 'select';
  const typing = !plain && editor.allowTyping === true;
  const async = !plain && editor.async === true;
  // Plain select rows are theme-sized; the rich picker uses cellHeight or the default.
  const itemHeight = plain ? DEFAULT_OPTION_HEIGHT : editor.cellHeight ?? DEFAULT_OPTION_HEIGHT;
  const maxHeight = editor.valueListMaxHeight ?? DEFAULT_LIST_MAX_HEIGHT;
  const [listId] = useState(() => `og-rich-list-${++nextListId}`);
  const [options, setOptions] = useState<readonly CellValue[]>([]);
  const [highlight, setHighlight] = useState(-1);
  const [open, setOpen] = useState(!plain || Boolean(initialText));
  const [scrollTop, setScrollTop] = useState(0);
  // Async picker phases: idle (open/cleared/debouncing), loading, empty, ready.
  const [phase, setPhase] = useState<'idle' | 'loading' | 'empty' | 'ready'>('idle');
  const loading = phase === 'loading';
  const [searched, setSearched] = useState(false);
  // A char-seeded typing open shows the seed char from first paint.
  const [input, setInput] = useState(typing ? (initialText ?? optionLabel(value)) : '');
  const [compositionTick, setCompositionTick] = useState(0);
  const [syncTick, setSyncTick] = useState(0);
  const [coords, setCoords] = useState<PopupCoords>();
  const selectedRef = useRef(value);
  const typeAheadRef = useRef<TypeAheadState>({ text: '', at: 0 });
  // Printable keys blind-typed while a one-shot list is still Loading.
  const pendingCharsRef = useRef<string[]>([]);
  // Escape-collapse while Loading voids queued keys and the pending char seed.
  const voidSeedRef = useRef(false);
  const hostRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLInputElement | HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const tokenRef = useRef(0);
  const endedRef = useRef(false);
  const composingRef = useRef(false);

  // Deferred .then maps a synchronously throwing values() to a rejection, like the reference catch.
  const resolveValues = useCallback((search: string) => Promise.resolve().then(
    () => (typeof editor.values === 'function' ? editor.values(row, search) : editor.values),
  ) as Promise<CellValue[]>, [editor.values, row]);

  // Sync editors load once on open; async editors resolve via keystroke searches.
  useLayoutEffect(() => {
    if (async) {
      if (initialText) {
        setInput(initialText);
        setSearched(true);
      }
      return;
    }
    const applyList = (raw: readonly CellValue[] | null | undefined, syncList: boolean) => {
      // Nullish/non-array resolutions mount an empty picker (null-safe setValueList).
      const list = Array.isArray(raw) ? raw : [];
      let next = seedHighlight(list, value);
      setOptions(list);
      // Sync typing lists seed fuzzy at mount; Promise settles keep box text only.
      if (initialText && typing && syncList) {
        next = fuzzySuggestionIndex(list, initialText);
      } else if (initialText && !typing && !voidSeedRef.current) {
        const seeded = typeAhead(list, next, typeAheadRef.current, initialText, Date.now());
        typeAheadRef.current = seeded.state;
        if (seeded.index >= 0) next = seeded.index;
      }
      // Keys blind-typed during Loading replay after any char-seeded open.
      if (!typing && pendingCharsRef.current.length) {
        const replayed = replayPendingTypeAhead(
          list, next, pendingCharsRef.current, typeAheadRef.current,
        );
        pendingCharsRef.current = [];
        typeAheadRef.current = replayed.state;
        next = replayed.index;
      }
      setHighlight(next);
    };
    // A preflighted one-shot source needs no second invocation.
    if (initialOptions) {
      if (typeof (initialOptions as Promise<unknown>).then === 'function') {
        let active = true;
        const carried = initialOptions as Promise<readonly CellValue[]>;
        // Pending promises show Loading from first paint; settled ones never do.
        if (initialLoading(carried)) setPhase('loading');
        carried.then(
          (list) => { if (active) { applyList(list, false); setPhase('idle'); } },
          () => { if (active) {
            pendingCharsRef.current = []; setOptions([]); setHighlight(-1); setPhase('idle');
          } },
        );
        return () => { active = false; };
      }
      applyList(initialOptions as readonly CellValue[], true);
      return;
    }
    // Static arrays skip preflight; their list is available synchronously.
    if (Array.isArray(editor.values)) {
      applyList(editor.values, true);
      return;
    }
    let active = true;
    // A throwing/rejecting one-shot source settles as an empty list.
    resolveValues('').then((list) => {
      if (!active) return;
      applyList(list, false);
    }, () => { if (active) { setOptions([]); setHighlight(-1); } });
    return () => { active = false; };
    // Remount-per-open contract: the host keys this component by open epoch.
  }, []);

  useLayoutEffect(() => registerCandidate?.(() => selectedRef.current), [registerCandidate]);

  // Focus enters the field on open so the editor owns every keystroke; the
  // typing box opens fully selected, or caret-parked for a char-seeded open.
  useLayoutEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    field.focus({ preventScroll: true });
    if (field instanceof HTMLInputElement) {
      if (initialText) field.setSelectionRange(field.value.length, field.value.length);
      else field.select();
    }
  }, []);

  // Async search: 300ms per-keystroke debounce. Changes drop the stale list
  // immediately; requests wait for IME composition to end; empty box goes idle.
  useEffect(() => {
    if (!async || !searched) return;
    tokenRef.current += 1;
    setPhase('idle');
    setOptions([]);
    setHighlight(-1);
    if (composingRef.current || input === '') return;
    const token = tokenRef.current;
    const timer = window.setTimeout(() => {
      setPhase('loading');
      resolveValues(input).then((raw) => {
        if (token !== tokenRef.current) return;
        // A nullish resolution leaves the picker idle (hidden, no status).
        if (raw == null) {
          setOptions([]);
          setHighlight(-1);
          setPhase('idle');
          return;
        }
        const list = Array.isArray(raw) ? raw : [];
        setOptions(list);
        // Re-park on the opened value when the resolved list contains it; a
        // nullish opened value keeps the first-row highlight (refresh guard).
        const seeded = value != null ? findOptionIndex(list, value) : -1;
        setHighlight(list.length ? Math.max(0, seeded) : -1);
        setPhase(list.length ? 'ready' : 'empty');
      }, () => {
        // A rejected search maps to the empty No-matches state, not idle.
        if (token === tokenRef.current) setPhase('empty');
      });
    }, ASYNC_SEARCH_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      tokenRef.current += 1;
    };
  }, [input, async, searched, resolveValues, compositionTick]);

  // Status row only while loading or after an empty resolve; idle shows nothing.
  const showNoMatches = phase === 'empty';
  const showStatus = loading || showNoMatches;

  // -1 resets list to top; syncTick re-runs correction on same-index post-scroll actions.
  useLayoutEffect(() => {
    // Collapse unmounts the list; reset state so reopen pairs the fresh scroller with state 0.
    if (!open) { setScrollTop(0); return; }
    const viewport = listRef.current;
    if (!viewport) return;
    if (highlight < 0) {
      if (options.length > 0 && viewport.scrollTop !== 0) { viewport.scrollTop = 0; setScrollTop(0); }
      return;
    }
    const top = highlight * itemHeight;
    if (top < viewport.scrollTop) viewport.scrollTop = top;
    else if (top + itemHeight > viewport.scrollTop + viewport.clientHeight) {
      viewport.scrollTop = top + itemHeight - viewport.clientHeight;
    }
  }, [highlight, itemHeight, open, options.length, syncTick, Boolean(coords)]);

  useLayoutEffect(() => {
    if (!open) return;
    const place = (event?: Event) => {
      if (event?.target instanceof Node && listRef.current?.contains(event.target)) return;
      const rect = fieldRef.current?.getBoundingClientRect();
      if (!rect) return;
      const content = showStatus ? 41 : options.length * itemHeight;
      const height = Math.min(maxHeight, content);
      const above = rect.bottom + height > window.innerHeight && rect.top - height > 0;
      const left = rect.left;
      const top = above ? rect.top - height : rect.bottom;
      const width = rect.width;
      setCoords(prev => (prev && prev.left === left && prev.top === top && prev.width === width
        ? prev : { left, top, width }));
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, options.length, showStatus, itemHeight, maxHeight]);

  const finish = useCallback((next: CellValue | undefined) => {
    if (endedRef.current) return;
    endedRef.current = true;
    selectedRef.current = next;
    save(next);
  }, [save]);

  const commitHighlight = useCallback(() => {
    finish(highlightPick(options, highlight, selectedRef.current));
  }, [highlight, options, finish]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    // True only for selection-moving keys; modifier/caret keys leave manual scroll alone.
    if (handleRichKeyDown(event, {
      open, plain, typing, async, loading, options, highlight, value, itemHeight,
      // Two-stage Escape only while the popup has visible content; an empty
      // zero-height container cancels on the first Escape, like the reference.
      canCollapse: plain || options.length > 0 || showStatus,
      listRef, fieldRef, typeAheadRef, composingRef, endedRef,
      setOpen, setHighlight,
      queuePendingChar: (char) => { pendingCharsRef.current.push(char); },
      voidPendingSeed: () => { pendingCharsRef.current = []; voidSeedRef.current = true; },
      finish, commitHighlight, cancel,
    })) setSyncTick(tick => tick + 1);
  };

  const onBlur = (event: React.FocusEvent) => {
    if (hostRef.current?.contains(event.relatedTarget as Node)) return;
    finish(selectedRef.current);
  };

  // Plain rows stay mounted (non-virtualized); virtual rows gate on visibility.
  const activeHighlight = plain || highlightIsVisible(highlight, scrollTop, itemHeight, maxHeight, options.length) ? highlight : -1;

  const combobox = {
    role: 'combobox' as const, 'aria-expanded': open, 'aria-label': label,
    ...(open ? { 'aria-controls': listId } : {}),
    ...(open && activeHighlight >= 0 ? { 'aria-activedescendant': `${listId}-${activeHighlight}` } : {}),
  };

  const windowSlice = virtualWindow(
    clampScrollTop(scrollTop, itemHeight, options.length, maxHeight),
    maxHeight, itemHeight, options.length,
  );
  const displayEmpty = value == null || optionLabel(value) === '';

  return (
    <div ref={hostRef} className="og-rich-select" data-og-editor={editor.type}>
      {typing ? (
        <input
          ref={fieldRef as React.RefObject<HTMLInputElement>}
          className="og-rich-input"
          value={input}
          placeholder={async ? PLACEHOLDER_SEARCH : PLACEHOLDER_SELECT}
          {...combobox}
          onChange={event => {
            const next = event.currentTarget.value;
            setInput(next);
            setSyncTick(tick => tick + 1);
            if (async) setSearched(true);
            else setHighlight(fuzzySuggestionIndex(options, next));
          }}
          onCompositionStart={() => { composingRef.current = true; }}
          onCompositionEnd={() => {
            composingRef.current = false;
            setCompositionTick(tick => tick + 1);
          }}
          onKeyDown={onKeyDown}
          onBlur={onBlur}
        />
      ) : (
        <div
          ref={fieldRef as React.RefObject<HTMLDivElement>}
          className={['og-rich-field', plain && !open ? 'og-rich-collapsed' : ''].filter(Boolean).join(' ')}
          tabIndex={0}
          {...combobox}
          // A click toggles through the same reset as Escape: re-park the highlight and drop the type-ahead buffer.
          onClick={() => { if (!plain) return; typeAheadRef.current = { text: '', at: 0 }; setHighlight(seedHighlight(options, value)); setOpen(current => !current); }}
          onKeyDown={onKeyDown}
          onBlur={onBlur}
        >
          <span className={displayEmpty ? 'og-rich-display og-rich-placeholder' : 'og-rich-display'}>
            {displayEmpty ? PLACEHOLDER_SELECT : optionLabel(value)}
          </span>
        </div>
      )}
      {open && coords && (
        <div className="og-rich-popup" style={{ position: 'fixed', left: coords.left, top: coords.top, width: coords.width }}>
          <RichSelectList
            ref={listRef}
            listId={listId}
            label={label}
            plain={plain}
            options={options}
            highlight={activeHighlight}
            value={value}
            itemHeight={itemHeight}
            maxHeight={maxHeight}
            sliceStart={windowSlice.start}
            sliceEnd={windowSlice.end}
            onScroll={setScrollTop}
            onPick={finish}
          />
          {showStatus && (
            <div className={showNoMatches ? 'og-rich-status og-rich-no-matches' : 'og-rich-status'}>
              {loading ? LOADING_TEXT : NO_MATCHES_TEXT}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
