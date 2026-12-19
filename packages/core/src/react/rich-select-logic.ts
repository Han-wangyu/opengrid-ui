import type { CellValue } from '../engine/protocol';

export const TYPE_AHEAD_TIMEOUT_MS = 1000;
export const ASYNC_SEARCH_DEBOUNCE_MS = 300;
export const DEFAULT_LIST_MAX_HEIGHT = 200;
// Theme row height (icon size plus vertical widget spacing): both the plain
// select rows and the rich picker's unconfigured rows are 24px.
export const DEFAULT_OPTION_HEIGHT = 24;
export const PLACEHOLDER_SELECT = 'Select an option...';
export const PLACEHOLDER_SEARCH = 'Type to search...';
export const LOADING_TEXT = 'Loading...';
export const NO_MATCHES_TEXT = 'No matches';

// NFD decomposition with combining-mark stripping, then locale lower case:
// the observable type-ahead fold (e.g. "Ç" matches "cuba").
export function foldOptionText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
}

export function optionLabel(value: CellValue | undefined): string {
  return value == null ? '' : String(value);
}

// Strict, type-preserving match including an explicit null option; unmatched
// and out-of-list values yield -1 so the editor can seed the keyboard
// highlight at the first option while the committed value stays untouched.
export function findOptionIndex(
  options: readonly CellValue[],
  value: CellValue | undefined,
): number {
  return options.findIndex(candidate => candidate === value);
}

// Picker (re)open parks the highlight on the current value, falling back to
// the first option for an out-of-list or unmatched seed. An explicit null
// option is a legitimate match; a missing field (undefined) seeds as null,
// mirroring the reference showPicker() `value ?? null` lookup. Selection marks
// stay separate: the reference never flags the null row aria-selected.
export function seedHighlight(
  options: readonly CellValue[],
  value: CellValue | undefined,
): number {
  const found = findOptionIndex(options, value ?? null);
  return found >= 0 ? found : (options.length ? 0 : -1);
}

// Keyboard commit rule: a parked highlight always wins, including an explicit
// null option; only the absence of a highlight falls back to the opened value
// (which is itself undefined for a row missing the field). The null-vs-
// undefined distinction is load-bearing (null is a valid option).
export function highlightPick(
  options: readonly CellValue[],
  highlight: number,
  fallback: CellValue | undefined,
): CellValue | undefined {
  if (highlight < 0 || highlight >= options.length) return fallback;
  return options[highlight] as CellValue;
}

// Edit-distance relevance used by the typing picker: lower means closer. A
// verbatim case-insensitive substring scores by its position (a prefix scores
// zero); otherwise a two-row Levenshtein distance is normalized by a bonus
// rewarding exact case, consecutive characters and early positions.
function similarityDistance(source: string, target: string): number {
  const sourceLength = source.length;
  const targetLength = target.length;
  if (targetLength === 0) return sourceLength;
  let sourceLower = source.toLocaleLowerCase();
  let targetLower = target.toLocaleLowerCase();
  if (sourceLength > 0) {
    const position = targetLower.indexOf(sourceLower);
    if (position >= 0) return position * 0.01;
  }
  let longer = source;
  let longerLower = sourceLower;
  let shorter = target;
  let shorterLower = targetLower;
  if (sourceLength < targetLength) {
    longer = target;
    longerLower = targetLower;
    shorter = source;
    shorterLower = sourceLower;
  }
  // Loop dimensions deliberately keep the entry lengths: after a swap only the
  // leading prefix of the now-longer string is scored, an observable behavior
  // of the reference ranking that the diff matrix pins down.
  let previous = new Array<number>(targetLength + 1);
  let current = new Array<number>(targetLength + 1);
  for (let j = 0; j <= targetLength; j += 1) previous[j] = j;
  let bonus = 0;
  const earlyLimit = sourceLength / 2 - 10;
  for (let i = 1; i <= sourceLength; i += 1) {
    current[0] = i;
    for (let j = 1; j <= targetLength; j += 1) {
      if (longerLower[i - 1] !== shorterLower[j - 1]) {
        const insert = current[j - 1] as number;
        const remove = previous[j] as number;
        const replace = previous[j - 1] as number;
        let cost = insert < remove ? insert : remove;
        if (replace < cost) cost = replace;
        current[j] = cost + 1;
        continue;
      }
      bonus += 1;
      if (longer[i - 1] === shorter[j - 1]) bonus += 1;
      if (i > 1 && j > 1 && longerLower[i - 2] === shorterLower[j - 2]) {
        bonus += 1;
        if (longer[i - 2] === shorter[j - 2]) bonus += 1;
      }
      if (i < earlyLimit) bonus += 1;
      current[j] = previous[j - 1] as number;
    }
    const swap = previous;
    previous = current;
    current = swap;
  }
  return (previous[targetLength] as number) / (bonus + 1);
}

// Full-string picker search for the typing flavor: every input change scores
// the whole option list and parks the highlight on the closest relevant match,
// clearing it when no option beats the relevance threshold. The list itself is
// never filtered in the synchronous picker.
export function fuzzySuggestionIndex(options: readonly CellValue[], input: string): number {
  if (input === '') return -1;
  let best = -1;
  let bestScore = Infinity;
  for (let index = 0; index < options.length; index += 1) {
    const label = optionLabel(options[index] as CellValue);
    const score = similarityDistance(input, label);
    if (score < Math.max(label.length, input.length) && score < bestScore) {
      bestScore = score;
      best = index;
    }
  }
  return best;
}

export interface TypeAheadState {
  text: string;
  at: number;
}

// Type-ahead state machine: a 1s accumulation window, prefix matching on folded
// text, and repeated-same-character cycling across the matching options. A
// no-match keeps the highlight where it was but still advances the buffer.
export function typeAhead(
  options: readonly CellValue[],
  highlighted: number,
  state: TypeAheadState,
  char: string,
  now: number,
): { index: number; state: TypeAheadState } {
  const foldedChar = foldOptionText(char);
  if (foldedChar === '') return { index: highlighted, state };
  const active = state.text !== '' && now - state.at <= TYPE_AHEAD_TIMEOUT_MS;
  const text = (active ? state.text : '') + foldedChar;
  const next = { text, at: now };
  const first = text[0] as string;
  const cycling = text === first.repeat(text.length);
  const search = cycling ? first : text;
  const start = cycling ? highlighted + 1 : 0;
  for (let i = 0; i < options.length; i += 1) {
    const idx = (start + i) % options.length;
    const label = foldOptionText(optionLabel(options[idx] as CellValue).trimStart());
    if (label.startsWith(search)) return { index: idx, state: next };
  }
  return { index: -1, state: next };
}

// Replays keys blind-typed while a one-shot list was still loading. The
// reference holds every pending key outside the 1s accumulation window and
// walks them through the type-ahead machine in arrival order at settle, so
// same-char cycling and multi-char prefixes resolve as if typed on the full
// list; no-match steps keep the highlight reached by the previous step. The
// incoming state carries a char-seeded open's buffer when one exists.
export function replayPendingTypeAhead(
  options: readonly CellValue[],
  seed: number,
  chars: readonly string[],
  initial: TypeAheadState = { text: '', at: 0 },
): { index: number; state: TypeAheadState } {
  let index = seed;
  let state: TypeAheadState = initial;
  for (const char of chars) {
    const result = typeAhead(options, index, state, char, Date.now());
    state = result.state;
    if (result.index >= 0) index = result.index;
  }
  return { index, state };
}

// Arrow navigation clamps at both ends (no wrap); with no highlight both
// directions park on the first option, matching the reference.
export function moveHighlight(current: number, key: string, total: number): number {
  if (total === 0) return -1;
  if (current < 0) return 0;
  const next = current + (key === 'ArrowUp' ? -1 : 1);
  return Math.max(0, Math.min(next, total - 1));
}

// Page keys are no-ops without options; with no highlight the index math
// runs from -1, so PageDown lands one page in and PageUp clamps to the first
// row, matching the reference's page-size rule floor(clientHeight/itemHeight).
// A zero viewport (maxHeight below one row) passes through as a zero-size step:
// PageDown stays put and PageUp from -1 still parks on the first row.
export function pageHighlight(
  current: number,
  key: string,
  total: number,
  pageSize: number,
): number {
  if (total === 0) return -1;
  if (key === 'Home') return 0;
  if (key === 'End') return total - 1;
  if (key === 'PageDown') return Math.min(current + pageSize, total - 1);
  return Math.max(current - pageSize, 0);
}

interface VirtualWindow {
  start: number;
  end: number;
}

// Bounded render slice for the virtualized list: only the visible options plus
// an overscan margin become DOM nodes, regardless of the total option count.
export function virtualWindow(
  scrollTop: number,
  clientHeight: number,
  rowHeight: number,
  total: number,
  overscan = 2,
): VirtualWindow {
  if (total === 0 || rowHeight <= 0) return { start: 0, end: 0 };
  const first = Math.floor(scrollTop / rowHeight);
  const visible = Math.ceil(clientHeight / rowHeight);
  const start = Math.max(0, first - overscan);
  const end = Math.min(total, first + visible + overscan);
  return { start, end: Math.max(start, end) };
}

export function clampScrollTop(
  scrollTop: number,
  rowHeight: number,
  total: number,
  clientHeight: number,
): number {
  return Math.max(0, Math.min(scrollTop, Math.max(0, total * rowHeight - clientHeight)));
}

// The reference publishes aria-activedescendant only while the highlighted
// row has any pixel inside the viewport; scrolling it away clears the
// reference, and scrolling back restores it without a keystroke.
export function highlightIsVisible(
  index: number, scrollTop: number, rowHeight: number, maxHeight: number, total: number,
): boolean {
  if (index < 0 || index >= total || rowHeight <= 0 || maxHeight <= 0) return false;
  const top = index * rowHeight;
  return top + rowHeight > scrollTop && top < scrollTop + Math.min(maxHeight, total * rowHeight);
}

// Structural slice of the neutral picker descriptor; kept local so this module
// stays free of React-level type imports.
interface OneShotPicker<T> {
  async?: boolean;
  // A select ignores async at the component, so its function sources preflight despite the flag.
  type?: 'rich-select' | 'select';
  values: ((row: T, search: string) => CellValue[] | Promise<CellValue[]>) | readonly CellValue[];
}

type OneShotPreflight =
  | { kind: 'skip' }
  | { kind: 'refuse' }
  | { kind: 'ready'; options: readonly CellValue[] }
  | { kind: 'pending'; source: Promise<readonly CellValue[]> };

// Preflight runs one microtask drain before the editor mounts. A carried
// promise whose reactions fire inside that drain is already settled and must
// not flash Loading; a promise still pending gets a synchronous Loading phase
// in the mount commit, matching the reference.
const pendingGates = new WeakMap<Promise<unknown>, { pending: boolean }>();

export function initialLoading(source: Promise<unknown>): boolean {
  return pendingGates.get(source)?.pending === true;
}

// The reference builds the rich editor synchronously: a one-shot values
// callback that throws, or returns a non-array non-thenable, aborts
// construction (no popup, no started event); a nullish result mounts an empty
// picker and a rejected promise still opens an empty picker. Full-async
// editors and static arrays never preflight. The thenable is carried forward
// so the source runs exactly once; its detached rejection guard covers the
// gap before the editor mounts.
export function preflightOneShot<T>(
  descriptor: OneShotPicker<T> | undefined,
  row: T,
): OneShotPreflight {
  if (!descriptor
    || (descriptor.type !== 'select' && descriptor.async === true)
    || typeof descriptor.values !== 'function') {
    return { kind: 'skip' };
  }
  let result: unknown;
  try {
    result = descriptor.values(row, '');
  } catch {
    return { kind: 'refuse' };
  }
  if (result == null) return { kind: 'ready', options: [] };
  if (Array.isArray(result)) return { kind: 'ready', options: result as readonly CellValue[] };
  if (typeof (result as Promise<unknown>).then === 'function') {
    const source = Promise.resolve(result as Promise<CellValue[]>);
    source.catch(() => {});
    const gate = { pending: true };
    source.then(() => { gate.pending = false; }, () => { gate.pending = false; });
    pendingGates.set(source, gate);
    return { kind: 'pending', source };
  }
  return { kind: 'refuse' };
}
