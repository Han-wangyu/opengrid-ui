# Rich-select editor behavioral notes

Registered behavioral boundaries of the M7 `rich-select-editor` port against
the AG Grid 37.0.0 reference (`agRichSelectCellEditor` /
`agSelectCellEditor`, themeQuartz). Every entry was live-probed against the
official UMD build in the differential fixture
(`tests/conformance/reference/rich-select.html`) and is locked by the gates
in `tests/conformance/specs/rich-select*.spec.ts` plus the pure-logic tests
in `packages/core/src/react/rich-select-logic.test.ts`. Implementation lives
in `packages/core/src/react/rich-select.tsx`,
`rich-select-logic.ts` and the compat translation in
`packages/compat/src/options/columns.ts`.

## 1. Editor flavors

| v37 editor | OpenGrid surface | Open shape |
| --- | --- | --- |
| `agRichSelectCellEditor` | `RichSelectEditor` (`og-rich-select`) | expanded listbox, virtualized rows, combobox |
| `agRichSelectCellEditor` + `allowTyping` | same component, typing input | input combobox, full-string fuzzy highlight; typed text never becomes the value |
| `agRichSelectCellEditor` + `filterListAsync` | same component, async FSM | input combobox, debounced promise values |
| `agSelectCellEditor` | same component, `plain` mode | collapsed field; click expands a non-virtualized list |

One component hosts all four flavors; the plain flag and the async flag select
the render and state-machine branches. The compat layer only translates the
option names — no editor class is re-exported.

## 2. Synchronous picker contract

- Opening commits in two frames: root + combobox + `aria-expanded` at ~5 ms,
  focus move at ~8 ms, seeded `aria-activedescendant` and the virtual option
  rows at ~15 ms (MutationObserver-measured in the reference). The
  differential driver waits for the active option node itself to mount, so
  neither side is read mid-commit.
- Combobox: `role="combobox"`, `aria-haspopup`-free, `aria-expanded`
  true/false, `aria-controls` pointing at the list id, `aria-label` equal to
  the column header, `aria-activedescendant` equal to the highlighted row id.
- List: `role="listbox"`, every row `role="option"` with 1-based
  `aria-posinset` and the full option count as `aria-setsize`;
  `aria-selected="true"` is set on exactly one row — the current cell value.
- Highlight is published **only** through `aria-activedescendant` on the rich
  picker: reference rich rows carry no active class at all. Plain
  `ag-select` rows additionally carry `ag-active-item` / `ag-selected-item`.
  OpenGrid marks its highlight with `og-rich-option-highlight` and the same
  active-descendant id contract; the conformance driver therefore derives
  "active" purely from id equality on both sides.
- Out-of-list cell values seed the keyboard highlight at the first
  option (posinset 1) with `aria-selected=false`; the committed value is not
  touched until the user picks. Enter on that highlight commits the first
  option with the standard started/changed/stopped event triple, preserving
  `oldValue: null` for null cells. When the option list contains an explicit
  null row, a null *cell* reopens pre-highlighted on that null row
  (live-probed posinset 2, even though the picker's internal value setter
  guards non-null matches — the list component's own selection pass parks the
  highlight there; runtime behavior overrides the source-level inference).
  An `undefined` cell (field absent from the row data) follows the same
  highlight rule as a null cell: `showPicker()` seeds its lookup with
  `value ?? null`, so the null row is highlighted when the list contains one
  (live-probed posinset 2), otherwise the first row takes over. Selection is
  stricter than highlighting: the list's `selectValue()` early-returns on
  `value == null`, so neither a null nor an undefined cell ever marks a row
  `aria-selected="true"` (concrete values like `Alpha` still do). An
  untouched `undefined` cell also never becomes a write — blur or collapsed
  Enter closes the editor with only `cellEditingStopped { valueChanged: false }`
  and no `cellValueChanged`, because the undefined candidate carries through
  the save channel instead of being coerced to null. The null row remains
  fully committable — ArrowDown onto it followed by Enter (or a mouse click)
  commits `null`, distinguished from "no highlight" only by the highlight
  index (`highlightPick`).
- Type-ahead uses NFD decomposition with combining-mark stripping followed by
  locale lower case (`foldOptionText`), accumulates inside a 1000 ms window,
  prefix-matches, and cycles through same-initial options when the same
  character is repeated. It moves the highlight **without filtering the
  list**; a no-match keeps the highlight where it was while still advancing
  the buffer.
- Escape is two-stage: first Escape collapses the list and emits no event;
  the second cancels editing, emitting only `cellEditingStopped` with
  `valueChanged: false`. Two-stage handling exists only while the popup has
  visible content (options or a status row). An async picker whose popup is
  currently empty (idle/debounce) and an empty one-shot picker
  (`null`/rejected Promise/`[]` → zero-height `role="presentation"`
  container, no status) cancel on the **first** Escape with the full
  started/stopped event pair — the reference only swallows Escape while its
  list GUI is visible, otherwise the grid's own Escape handling closes the
  editor. While a delayed one-shot promise is pending the `Loading...` row
  counts as visible content: first Escape collapses (status unmounts,
  `aria-expanded=false`, editor retained), and after settle a second Escape
  cancels.
- Enter while any one-shot list (typing or not) is still in its
  `Loading...` phase is swallowed on both grids: the editor stays open with
  only `cellEditingStarted`, and the list settles normally afterward. Once
  settled, Enter commits the highlight. The rule is deliberately
  flavor-specific: a full-async `filterListAsync` picker and an empty
  settled picker both commit and close on Enter even while a search request
  is loading. The key handler carries `loading` and `async` flags so the
  swallow applies only to `open && loading && !async`; Tab is not swallowed
  and commits the parked pick during the same pending window.
- Printable keys blind-typed while a non-typing one-shot list is still
  `Loading...` never run against the empty list (which would poison the
  shared type-ahead buffer): they are queued and, at settle, replayed
  through the type-ahead machine in arrival order as if typed on the full
  list. The queue sits outside the normal 1 s accumulation window (a
  1200 ms load still replays), same-char cycling and multi-char prefixes
  resolve normally, no-match steps retain the previously reached
  highlight, and a char-seeded open's buffer (`initialText`) continues
  into the queued sequence. A rejected one-shot clears the queue and
  settles on the empty picker. The full-async search path never queues —
  its keystrokes drive the debounced search instead. An Escape-collapse
  while the list is still Loading voids that queue together with the
  pending char seed: reopening inside the same Loading window and
  settling lands on the first-row seed (Alpha), while keys blind-typed
  after the reopen still queue and replay independently (fresh `s` →
  SlowA). The void only applies while Loading; collapsing a settled list
  keeps the ordinary re-park semantics.
- Tab with an open rich picker commits the parked highlight (including an
  explicit null option) before native focus movement; the list container is
  `tabIndex=-1`, so focus can never trap inside the popup. A **plain** select
  differs: Tab while its list is expanded never commits the moved highlight —
  the editor stops on the opened value with no `cellValueChanged`
  (`valueChanged: false`), whether the highlight arrived via arrow keys or a
  char seed (round-18 gates). Live probing shows the reference grid
  additionally moves straight into editing the next cell
  (full started/changed/stopped chain, focus lands on that cell's editor
  input); OpenGrid ends the edit session instead. That grid-level "open the
  next cell for editing" navigation is registered as an M8 keyboard concern;
  the shared differential gate asserts the commit and the no-trap contract on
  both sides.
- Moving the highlight then blurring another cell stops editing on the
  original value; no `cellValueChanged` fires.

## 3. Typing picker (`allowTyping`)

- v37.0.0 ignores the configured `inputPlaceholder` and always renders
  `Select an option...` for synchronous typing pickers; async pickers render
  `Type to search...`. OpenGrid ships the same two literals.
- On open the current value is prefilled and fully selected
  (`selectionStart=0`, `selectionEnd=length`), so the first keystroke
  replaces it. A char-seeded open (the keyboard char passed into
  `startEditingCell`) instead shows that seed char in the box from first
  paint. With a synchronously available list (a static array or a sync
  callback preflighted to a ready array) the seed runs the relevance
  ranking below at mount: a match parks the highlight on it (seed `b`
  → Beta, Enter commits with `cellValueChanged`) and a non-match clears
  the highlight to -1, after which Enter commits the opened value. A
  Promise list — even an already-resolved one — never re-runs the search
  at settle: the highlight stays on the seeded row and keystrokes typed
  while Loading simply append to the box, so an untouched char-seeded
  open commits the highlighted original value on Enter with
  `valueChanged: false` and no `cellValueChanged` event.
- Every input change (including Backspace) runs a full-string relevance
  ranking over the whole option list and parks the highlight on the closest
  match; a query with no relevant option clears the highlight to -1 and Enter
  then commits the opened value. From that cleared state either arrow key
  parks the highlight back on the first option — ArrowUp never wraps to the
  last row — and a second ArrowUp clamps on that first row; an empty list
  keeps no highlight under either arrow key. Page keys run their index math
  with the -1 starting index rather than no-op'ing: PageDown lands one viewport
  page in (a 10-row, four-visible list jumps to row 4) and PageUp clamps to
  the first row, while Home/End move the typing caret and never touch the
  highlight. A no-match clear while the list is scrolled into its middle also
  jumps the list back to the first row (`scrollTop` 0 on both sides); the
  reset persists through Backspace and repeated no-match keystrokes, and the
  next PageDown lands one page in without re-scrolling. The re-sync also
  fires when the action leaves the highlight index unchanged: a repeated
  no-match char, a Backspace to an empty box, or a first no-match char after
  manual scrolling all reset to the top, a navigation key that clamps on the
  same row (ArrowUp on the first row, in both typing and non-typing pickers)
  pulls that row back into view, and a matching char that re-suggests the
  row already highlighted re-syncs and re-announces it (round-13 gates).
  OpenGrid drives this with a per-action `syncTick` that re-runs the scroll
  correction even when the highlight value does not change. The tick is
  gated: `handleRichKeyDown` returns whether the key actually moved the
  selection (arrows, page keys, non-typing Home/End, a type-ahead hit, or a
  reopen) and only then bumps the tick, while modifier keys, typing
  Home/End/arrow caret moves, expanded Space and no-match type-ahead leave
  the user's manual scroll position untouched — the reference behaves
  identically (round-14 negative gates). Typing `onChange` (including IME
  composition updates) always bumps, matching the reference's re-dock on
  every search. Collapsing the picker resets the scroll state to zero, so a
  reopen pairs the freshly mounted DOM scroller with state zero instead of
  rendering a blank window (round-14 collapse-reopen gates, all three
  picker flavors). The scroll-correction effect also re-runs when the popup
  list mounts: its dependency carries `Boolean(coords)`, not the coordinate
  object itself, so only the unmounted→mounted flip triggers a correction.
  The popup re-positions on outer window scroll and viewport resize, and
  listening to the full coordinate object would re-dock a manually scrolled
  list every time the popup moved (round-16 regression gates); the boolean
  dependency keeps the first-open docking while later coordinate changes
  leave the manual scroll position alone on both grids. Every collapsed
  reopen path — ArrowDown/ArrowUp, Enter, Space, a printable key and the
  plain field click — re-parks the highlight on the cell value, so a
  click-collapse can never leave a stale highlight or scroll offset, and a
  non-plain collapsed ArrowUp returns no sync signal because it does not
  reopen (round-15/16 re-park gates and the keys-level reopen contract). The page step is
  `floor(clientHeight / itemHeight)` passed through with no minimum clamp, so
  a viewport shorter than one row (e.g. `valueListMaxHeight: 20`, row height
  30) makes PageDown a zero-size no-op even from -1, while PageUp from -1
  still parks the first row; the reference derives the identical step from
  the configured maxHeight — its rendered box is 2 px shorter, but OpenGrid's
  `clientHeight` equals the configured value, so the two formulas land on the
  same row at every measured height (30/60/90/120 boundaries pinned by
  round-12 gates). The list is never filtered and `aria-setsize` stays at the
  full option count. The ranking is a case-insensitive substring shortcut
  (prefix scores zero) followed by a bonus-normalized two-row Levenshtein
  distance; `fuzzySuggestionIndex` and its diff matrix are unit-tested in
  `rich-select-logic.test.ts`.
- While the picker is collapsed the hidden search still runs, but reopening
  re-parks the highlight on the current value; collapsed Enter commits that
  original value. Home/End move the input caret only and Space is inserted
  literally.
- Numeric option values keep their type end to end: a `3 → 5` edit commits
  JavaScript numbers on both sides, never strings.

## 4. Plain select

- Opens **collapsed** (`aria-expanded=false`, no listbox, no active
  descendant) on a DIV combobox; clicking the field toggles the list open.
- A char-seeded open (the keyboard char passed into `startEditingCell`)
  does not stay collapsed: the picker opens **expanded** with the seed
  highlight already parked — `b` lands on Banana (posinset 4), `a` on
  Apricot (posinset 2), and a no-match seed such as `z` parks the first
  row — and Enter immediately commits that highlight with the standard
  started/changed/stopped event triple. A click on the combobox of a
  char-seeded open collapses it instead of re-opening and re-parking
  (round-17 gates).
- `allowTyping` and `filterListAsync` params on a plain
  `agSelectCellEditor` are ignored: the field always renders the DIV
  combobox, never a typing INPUT, and click/keyboard open the ordinary
  non-virtualized list — the reference only honors those params on the
  rich editor (round-17 degradation gate). The same gating applies one
  layer up: `preflightOneShot` treats a `select` descriptor as non-async
  regardless of a stamped `async: true`, so a function-valued plain
  source still gets the open preflight (sync-throw refusal, pending
  `Loading...` gate) instead of silently falling through to the
  component's internal resolve path (round-18 preflight gate).
- Tab never commits a plain picker's highlight. With the list expanded
  — whether the highlight moved by arrow keys or a char seed — Tab
  stops editing on the opened value with only
  `cellEditingStopped { valueChanged: false }`; the rich picker is the
  only flavor whose Tab commits the parked row (round-18 gates).
- The expanded list is non-virtualized: all options render immediately, the
  container is `5 × 24 px = 120 px` high for five options and every row is
  24 px — the Quartz `--ag-list-item-height` default
  (`DEFAULT_OPTION_HEIGHT = 24`). A configured rich `cellHeight` does not
  affect plain rows on either side.
- The first open minimum-scrolls the cell value into view when it would
  otherwise render outside the initial window: with a 21-row list and the
  value parked at index 12 inside a 120 px viewport, both sides dock the
  row on first expand (keyboard and click alike), keeping
  `aria-activedescendant` on it. The registered 2 px box-model split
  (§7) makes the absolute offsets differ — reference `scrollTop` 194 vs
  OpenGrid 192 — and the round-15 gate pins them side-explicitly while
  asserting the shared active row, posinset 13, and active reference.
- Collapsing with a field click and reopening by click, Enter, Space or a
  printable character re-parks the highlight on the seeded cell row and
  resets `scrollTop` to zero on both sides; a highlight moved to another
  row before the click-collapse never survives the reopen. The click
  handler performs the same reset as Escape at the collapse instant —
  highlight re-park plus the type-ahead buffer cleared — so a character
  typed after a click-collapse cycles from the seeded row (e.g. seed
  Apple then `a` lands on Apricot) instead of reusing the stale highlight
  or composing with the pre-collapse buffer (`b` then collapse then `a`
  never reads as `ba`). A printable reopen runs type-ahead from the
  freshly seeded index even though the React state update from the reopen
  has not flushed inside the same keydown, and reports a sync signal on
  both hits and misses because the picker reopened (round-16 gates).
  ArrowDown shares the same reopen path, and the collapsed-state boolean
  contract differs only where the flavors differ: a plain collapsed
  ArrowUp reopens (signal true) while a rich collapsed ArrowUp stays
  collapsed (signal false).
- An empty plain list (`values: []`) still opens on click/ArrowDown with
  `aria-expanded=true` and no options; the first Escape collapses the
  popup while retaining the editor and the second Escape cancels editing,
  matching the reference's two-stage Escape for every plain flavor
  (`canCollapse` treats the plain picker as collapsible regardless of
  option count; round-16 empty-list gate). Enter on that same empty list
  splits on the commit channel and is registered as a structural
  divergence in §7 (round-17 side-explicit gate).
- A plain list carrying an explicit null option, opened on a cell with no
  value (undefined field; same shape for a null cell), parks the seed
  highlight differently: the reference SelectCellEditor lands on the
  first option (posinset 1) while OpenGrid reuses the shared rich seed
  helper (`value ?? null`) and lands on the null row (posinset 2). The
  split is highlight-only — Tab still stops with
  `cellEditingStopped { valueChanged: false }` and no
  `cellValueChanged` on both sides — and is registered in §7 with the
  round-19 side-explicit gates.

## 5. Async picker (`filterListAsync`) — four-phase FSM

Both sides implement the same observable state machine; the reference hides
its status row inside an `ag-hidden` wrapper while OpenGrid simply does not
mount it, which is DOM-shape, not contract, difference.

| Phase | Trigger | Container | Status | values() calls |
| --- | --- | --- | --- | --- |
| `idle` | open, or search cleared to empty | `role="presentation"`, height 0 | mounted but hidden | 0 at open |
| `loading` | debounce timer fires (~300 ms after last keystroke) | presentation | `Loading...` visible | +1 at dispatch |
| `empty` | promise resolves with zero rows | presentation, active descendant null | `No matches` visible | unchanged |
| `ready` | promise resolves with rows | flips to `role="listbox"`, options carry posinset/setsize | hidden | unchanged |

- The status stays hidden for the whole 300 ms debounce; `Loading...`
  appears only when the request actually dispatches, not at the keystroke.
- Backspacing the search back to empty returns to `idle` and does **not**
  issue another call.
- On open the input carries the current cell value fully selected, even
  though no values call has happened.
- Picking a resolved row emits the same started/changed/stopped triple as the
  synchronous picker.
- Every keystroke clears the stale list immediately (presentation, zero
  options) for the whole debounce; a whitespace-only query still dispatches
  while a truly empty box does not. When a resolved list contains the opened
  cell value, the highlight re-seeds on that row and the list minimum-scrolls
  it into view (the whitespace-resolved 42-country list parks on Germany,
  posinset 20, scrollTop 420 on both sides); otherwise the first row takes
  the highlight.
- Starting an IME composition from a ready/empty list applies the same
  immediate clear at `compositionstart`; the search itself stays held until
  `compositionend` (zero calls while composing, one dispatch with the
  committed text afterward).
- A rejected search (or a synchronously thrown values callback) is treated
  like an empty resolved list: the container stays presentation and the
  `No matches` status appears. The reference's full-async feature wraps both
  failure shapes in try/catch mapped to `setValueList([])`, which is the
  `STATE_NO_RESULTS` state. OpenGrid funnels both shapes into one rejection
  channel by invoking the source inside a deferred
  `Promise.resolve().then(...)`, so a sync throw cannot escape the debounce
  timer as an uncaught exception.
- One-shot (degraded or plain function) sources follow a stricter failure
  contract, live-probed on both grids via the `throwingDegradedTag` column:
  a **synchronous throw aborts editor construction** — no popup mounts, no
  `cellEditingStarted` fires, the source runs exactly once and no window
  error escapes the API call. A retarget into the failing column still
  closes the healthy editor with its normal `cellEditingStopped`
  (`valueChanged: false`) before the abort. The reference delivers the abort
  as a synchronous exception from `startEditingCell` and leaves a phantom
  editing marker whose column is undefined (its own `isEditing()` then
  crashes — an upstream bug, not emulated). OpenGrid runs the same
  one-shot call in an open preflight (`preflightOneShot`): a throw refuses
  the open before engagement or events, and a resolved list is handed to
  the picker as `initialOptions` so the source still runs exactly once. The
  standalone spreadsheet mount uses the same preflight, covering
  double-click and keystroke opens. A one-shot source that **returns a
  rejected promise** is not an abort on either grid: the editor opens with
  an empty presentation container and no status copy (the no-results copy
  requires the async `allowNoResultsCopy` flag), matching the reference's
  `setValueList` promise rejection branch.
- The full one-shot return-shape table was live-probed on both grids via
  the round-5 edge columns. Arrays (including empty) open normally with a
  started event; `null`/`undefined` mount the same empty
  `role="presentation"` picker, one call, no throw and no status text;
  numbers, strings and plain objects abort construction exactly like a
  sync throw (the reference itself fails with
  `valueList.then is not a function`, zero editor nodes, zero events, one
  call, plus the same phantom marker); a real Promise is consumed once and
  its resolution feeds the list — reject means the empty presentation
  picker, again with zero window errors. A non-Promise thenable (`.then`
  without a real Promise prototype) makes the reference throw
  `Cannot read properties of undefined (reading 'catch')`, so OpenGrid
  normalizes every thenable through `Promise.resolve(...)` before carrying
  it. In the full-async typing path the nullish split is different: a
  search resolving `null`/`undefined` leaves the container hidden in
  `idle` with no status text, while any other non-array resolution (or a
  rejection) shows `No matches`.
- A one-shot promise with a real pending window renders the same
  `Loading...` status row as the full-async loading phase while pending,
  then the resolved list (status unmounted, container flips to listbox) or
  — on reject — the empty presentation container with no status copy
  (never `No matches`, since the no-results copy needs the typing async
  flag). The round-6 `slowPromiseTag` / `slowRejectTag` columns (80 ms
  settle) pin this on both sides, including one edge call and the
  collapse-then-cancel Escape sequence while pending. A promise that
  settles inside the open microtask drain (an already-resolved/rejected
  one-shot) must never flash `Loading...`: `preflightOneShot` attaches a
  pending gate (`WeakMap` + settle reactions) that is authoritative by the
  time React mounts, and the editor enters the loading phase in its mount
  commit only when the gate still reads pending — measured onset dt 4–7 ms
  vs the reference's dt 8–11 ms, identical settle timing.
- `filterListAsync` is only honored when `allowTyping` is also enabled and
  `values` is a callback. Any other combination is a misconfiguration in the
  reference (warning 294) that degrades to a one-shot synchronous source:
  `values()` runs once on open, printable keys drive local type-ahead and no
  per-keystroke call ever happens. The compat seam reproduces the same
  three-condition gate (`columns.ts`), pinned by both unit tests and the
  `degradedTag` differential column.

## 6. Callback `values(params)` cadence and the param-key dialect

- A callback-based values option fires exactly once per open; reopening the
  editor fires it again (two opens → two calls). One-shot sources are
  resolved during the open preflight and their result reused by the picker
  (`prefetchedOptions` / `initialOptions`), so the preflight adds no second
  invocation — the existing cadence gates pin this on both the `city`
  callback column and the degraded `degradedTag` column. The rule holds for
  Promise-returning one-shots too: the preflight's `pending` branch carries
  the already-invoked Promise itself into the editor rather than calling
  the source again, with a detached rejection guard covering the microtask
  gap before React mounts; the round-5 `promiseResolveTag` /
  `promiseRejectTag` gates pin one call and zero leaked rejections. The
  same branch stamps each carried promise with a pending gate
  (`initialLoading`) so mount-time Loading rendering needs no second
  source call and no promise-state guessing inside the component.
- Deliberate, tested dialect: the reference passes its full internal params
  bean (23 own keys at open, including a circular `context.beans` graph and
  no `search` key until a search happens). OpenGrid passes the reduced
  `{ data, search }` contract with `search: ''` at open. The differential
  gate asserts both shapes explicitly rather than papering over the
  difference; async calls additionally record the scalar `search` sequence
  (`['ger', 'ita']`) and exact key sets.

## 7. Accepted structural divergences

- Virtual DOM node counts differ because the reference overscans roughly one
  row while OpenGrid renders a two-row overscan margin; the ARIA contract
  (posinset, setsize, selected, active descendant) is identical, so the
  gates assert the contract, not the node count. The measured E2 case
  (whitespace-resolved 42-country list re-seeded on Germany) mounts 7 vs 10
  nodes while both sides expose setsize 42, the same 1260 px content height,
  the same active row, and the same scroller `scrollTop` (420).
- The reference keeps hidden status markup mounted; OpenGrid mounts status
  rows only while visible. `visibleStatuses` filters the reference's
  `ag-hidden` wrappers, so observed status sequences match byte-for-byte.
- Popup positioning uses `position: fixed` computed from the field rect; the
  core package has no ReactDOM peer dependency and therefore no portal
  support. Placement parity is covered by the geometry and ARIA-contract
  probes in `tests/conformance/specs`, not by pixel screenshots. One
  placement-only split is registered here: on a viewport resize that flips
  the OpenGrid popup above the field, the reference popup keeps its prior
  top while OpenGrid's moves; the editor stays open and expanded on both
  sides, the list `scrollTop`, active descendant and option contract stay
  identical, so the difference is confined to popup geometry (round-16
  resize gate asserts the shared content facts, not the popup top).
- The reference wires a `bodyScroll` listener while a picker is open and
  closes it on any grid-body scroll (the cell editor's `afterGuiAttached`
  only softens this with `focus({ preventScroll: true })`). Starting an edit
  on a cell outside the viewport therefore expands the picker and then
  closes it ~5 ms later when the grid scrolls the cell into view, leaving a
  settled collapsed editor; the same editor opens expanded once the cell is
  already on screen. This is a popup-positioning side effect, not a property
  of any values-source configuration. Differential gates for far-right
  fixture columns pre-scroll the cell (`scrollCellIntoView`) so they measure
  the editor contract rather than scroll closure.
- The active reference follows strict viewport visibility on both grids
  (aligned in round 13; OpenGrid previously pinned the off-screen row in the
  DOM). `aria-activedescendant` exists only while the highlighted row has any
  pixel inside the list viewport — with 30 px rows a row kept at
  `scrollTop` 29 stays announced while 30 clears the reference to null, and
  the highlighted row is not rendered or highlight-styled while off-screen.
  Scrolling the row back into view restores the announcement without any
  keystroke, because the predicate (`highlightIsVisible`) is re-evaluated
  from the live scroll position. The internal highlight index never changes
  due to scrolling: Enter after scrolling away still commits the scrolled-away
  highlight on both sides, and no active-descendant id can ever dangle
  because an announced row is guaranteed inside the mounted render slice.
  The predicate additionally rejects out-of-range indexes
  (`index >= total`) and non-positive viewport heights, closing the
  transient dangling-id path when a list shrinks under a stale highlight.
  The non-virtualized plain select is exempt: every option row stays
  mounted, so its active reference survives scrolling the highlight out
  of view, exactly like the reference (round-14 plain gate). The round-1
  E4, round-13 visibility and round-14 gates pin the full sequence.
- Registered divergence, sub-row viewports only (`valueListMaxHeight` shorter
  than one row height): Home/End scroll alignment differs by 10 px while the
  highlighted index, commit value and events stay identical. With a 20 px
  viewport and 30 px rows over ten options, End on J9 lands the reference at
  `scrollTop` 270 (row-top aligned, clamped to the last row's top) versus
  OpenGrid's 280 (bottom-aligned via the generic in-view formula), and the
  following Home lands the reference at 10 versus OpenGrid's 0. Arrow
  navigation is identical through the same sequence (open 10, ArrowDown 40,
  ArrowUp 0 on both). The reference's rendered box is already 2 px shorter
  than the configured height in this strip, so pixel-identical geometry is
  structurally unavailable; the split is pinned side-explicitly by the
  round-13 sub-row gate to catch drift. Normal viewports (maxHeight ≥
  rowHeight) are pixel-identical for End/Home at every measured height.
- One-shot source failure differs only in the delivery channel, not the
  observable outcome. v37 constructs editors synchronously, so the throw
  escapes `startEditingCell` as an exception and leaves a phantom editing
  marker that crashes v37's own `isEditing()`. OpenGrid mounts editors from
  React effects and its compat `startEditingCell` bridge returns void by
  contract, so it cannot throw synchronously; the preflight refusal
  reproduces every externally visible fact (no editor, no events, one call,
  no page error, retarget stop still emitted) without emulating the
  exception or the phantom-marker corruption. The same refusal channel
  covers non-array non-thenable returns (numbers, strings, plain objects),
  which abort in the reference with `valueList.then is not a function` and
  in OpenGrid classify as `refuse`; nullish returns instead normalize to an
  empty list and open the empty picker on both grids. A browser keystroke
  open in v37 additionally surfaces the throw as a window `error` event
  while its double-click path swallows it — an upstream inconsistency
  OpenGrid does not reproduce; its keystroke path likewise refuses cleanly.
- A multi-microtask one-shot chain (e.g.
  `Promise.resolve().then(...)`, a synchronous thenable, or a `0ms`
  timer) opened by double-click can insert and remove the `Loading...`
  node inside one animation frame (~0.3 ms measured) on OpenGrid, while
  the reference shows no node at all. React 18 commits discrete-event
  updates synchronously, before the second microtask flips the preflight
  pending gate; API-triggered opens and single-microtask sources show
  zero insertions on both sides. The transient never paints and has no
  interaction or event effect, so it is registered rather than fixed —
  suppressing it would require deferring the mount-time Loading paint
  (losing the measured first-frame onset match) or delaying pending
  opens off the reference's synchronous construction path.
- A host that supplies a custom `renderEditor` bypasses
  `preflightOneShot` by design; if that renderer falls back to
  `RichSelectEditor`, no pending gate is available and a delayed
  one-shot promise shows no `Loading...` row (the editor's internal
  resolve path cannot distinguish a pending from a microtask-settled
  promise without reintroducing the settled-promise Loading flash). No
  fixture consumes this seam; the batch session and standalone
  spreadsheet paths both preflight and render the full Loading
  contract.
- List viewport box models differ by 2 px and by unconfigured default
  height. The reference viewport renders 2 px shorter than the
  configured `valueListMaxHeight` (measured 118 vs 120, 18 vs 20) while
  OpenGrid renders the configured value exactly; both expose a real
  native scroller with matching `scrollTop`/`scrollHeight`, and the
  delta never changes a page step because the reference counts pages
  from the configured height and OpenGrid's box equals it. With no
  explicit `valueListMaxHeight` the reference popup defaults to ~271 px
  (page step 11 at the 24 px default row) versus OpenGrid's
  `DEFAULT_LIST_MAX_HEIGHT = 200` (step 8); every fixture column either
  configures the height explicitly or pins only shared facts, so the
  default gap is registered here and tracked in the §8 deferred
  register rather than silently changing the shared popup constant.
  The same 2 px split appears in the plain first-expand docking:
  a value at index 12 of a 21-row, 24 px-row list in a 120 px window
  docks at reference `scrollTop` 194 vs OpenGrid 192, with the active
  row, posinset and active-descendant contract identical; the
  round-15 first-expand gate pins the pair side-explicitly instead of
  chasing pixel identity that the box model makes structurally
  unavailable.
- Empty plain-list Enter splits on the commit channel. With
  `values: []`, the reference `SelectCellEditor.getValue()` returns
  `undefined`, so Enter emits a `cellValueChanged` (the opened value
  survives as `oldValue`, the new value is `undefined`) plus
  `cellEditingStopped { valueChanged: true }` — the cell is cleared as a
  side effect of having no options at all. OpenGrid's `highlightPick`
  falls back to the opened value, so Enter emits only
  `cellEditingStopped { valueChanged: false }` with the original value
  preserved and no `cellValueChanged`. The destructive clear is an
  upstream artifact of the empty-options branch, not a contract worth
  reproducing; the round-17 gate pins both event shapes side-explicitly
  rather than emulating the clear.
- Plain null-option seed parking splits on highlight only. When a plain
  picker's option list contains an explicit null row and the opened cell
  has no value, the reference parks the seed highlight on the first
  option (posinset 1, e.g. `Alpha`) while OpenGrid's shared
  `seedHighlight(options, value ?? null)` helper parks it on the null
  row (posinset 2, empty label). The rich flavor's null-row parking
  matches the reference on both grids (§2), so only the plain branch
  diverges, and the divergence never reaches the commit channel: Tab,
  blur or collapse all end with `valueChanged: false` and no
  `cellValueChanged` on either side. A flavor-aware seed would have to
  thread `plain` through the line-capped component's mount effect, so the
  split stays registered here and the round-19 gates pin both highlight
  shapes plus the shared Tab contract side-explicitly until the M7
  refactor window frees headroom.

## 8. Deferred boundary register

| Surface | Boundary deferred | Landing |
| --- | --- | --- |
| `multiSelect` | multi-value rich editor, chips and plural ARIA | a later M7+ triage; no current task consumes it |
| `formatValue` | custom option formatting vs label string; without it v37 does not coerce non-string options for typing fuzzy match (mixed `[null, 1, 2, 10, true, false]` keeps posinset 1 on seed `1`/`t`), while OpenGrid's `optionLabel` string-coerces and would highlight — pinned as deferred, not a round-11 regression | same triage |
| `valueListGap`, `valueListMaxWidth` | popup spacing/max-width params | styling pass after the column-menu task |
| Unconfigured default list height | reference rich popup defaults to ~271 px (page step 11 at 24 px rows) vs OpenGrid `DEFAULT_LIST_MAX_HEIGHT = 200` (step 8); changing the constant shifts every unconfigured popup and its scroll-clamp geometry, so it waits for a dedicated geometry pass that re-baselines the affected gates together | M7 styling/geometry triage after column-menu |
| Sub-row Home/End scroll alignment | with `valueListMaxHeight` below one row height, End/Home docking differs by 10 px (End J9: reference 270 vs OpenGrid 280; Home A0: 10 vs 0) because the reference renders its box 2 px shorter than the configured height and clamps to row tops; highlight, commit and events are identical, normal viewports are pixel-identical, and the round-13 sub-row gate pins the split side-explicitly | same M7 styling/geometry triage; only fixable together with the 2 px box-model delta |
| Full-row editing `stopsOnSelect` | whether picking a row also leaves full-row edit mode | M7 `full-row-editing` |
| Non-printable / multi-character key normalization | third keyboard focus mode beyond type-ahead and typing | M8 keyboard triage (carried from the batch-edit notes) |
| Tab next-cell editing | after committing the highlight, the reference opens the adjacent cell's editor instead of ending the session (live-probed event chain) | M8 keyboard triage; round-2 Tab gate pins the shared commit/no-trap contract meanwhile |
| `stopEditingWhenCellsLoseFocus` blur option | global blur policy variant | M8 re-triage |
| `valuesPage`, `valuesPageInitialStartRow`, `valuesPageSize`, `valuesPageLoadThreshold` | server-side paged rich select (incremental loads on scroll, paged async filtering); OpenGrid has no paging transport, and a static-array + `valuesPage` config would silently stay synchronous at the compat seam | later M7+ paging triage; the compat param currently passes through unconsumed |

## 9. Gate inventory

- `rich-select.spec.ts` — eight synchronous gates (ARIA seed, type-ahead,
  two-stage Escape, out-of-list, null, blur, char seed, plain expand).
- `rich-select-typing.spec.ts` — four typing/numeric/callback gates.
- `rich-select-async.spec.ts` — three async FSM gates including the
  millisecond-ordered `Loading...` → `No matches` timeline.
- `rich-select-round1.spec.ts` — fourteen round-1 adversarial differential
  gates (fuzzy ranking and Backspace, collapsed keyboard matrix, IME
  composition from the cleared state, async debounce/whitespace/re-seed,
  same-tick retarget, viewport-gated active descendant), each asserted
  on both sides. The E4 gate now follows the round-13 alignment:
  scrolling the highlight out of view clears the active reference on
  both grids, scrolling back restores it without a keystroke, and Enter
  still commits the scrolled-away internal highlight.
- `rich-select-round2.spec.ts` — seven round-2 adversarial differential
  gates (explicit null-option keyboard and mouse commits, null-cell
  re-seeding, three-stage async Escape, IME composition from a ready list,
  Tab commit with the no-focus-trap contract, rejected-search No-matches
  state, misconfigured async degradation), each asserted on both sides.
  Shared side runner and window instrumentation live in `rich-sides.ts`
  and `rich-instrumentation.ts`.
- `rich-select-round3.spec.ts` — four round-3 adversarial differential
  gates (missing-field highlight-without-selection plus blur non-edit,
  missing-field collapsed-Enter non-edit, the null/undefined
  never-`aria-selected` rule against a concrete selected value, and
  synchronously throwing async values settling on `No matches` with zero
  uncaught exceptions), each asserted on both sides.
- `rich-select-round4.spec.ts` — two round-4 differential gates: an async
  list resolving with a null option keeps the first-row highlight (never
  re-parks on the null row) for both an explicit-null cell and a
  missing-field cell, matching the reference's `value != null` refresh
  guard; asserted on both sides.
- `rich-select-sync-throw.spec.ts` — two one-shot failure differential
  gates: a synchronously throwing degraded source mounts no editor, fires
  no events, runs once and produces no page error; a retarget into it still
  emits only the healthy editor's `cellEditingStopped`. The reference-side
  API exception is asserted side-explicitly as the registered bridge
  split. Window-error listeners are per-side with `finally` cleanup.
- `rich-select-edge-sources.spec.ts` — five round-5 edge-shape
  differential gates over one-shot return shapes: a resolved Promise is
  consumed once with its options rendered, a rejected Promise opens the
  empty presentation picker once with no leaked `unhandledrejection` /
  page error, a nullish return mounts that empty picker once with a started
  event, a primitive return aborts construction on both sides (reference
  throws `valueList.then is not a function`, OpenGrid refuses) with zero
  editors/events and one call, and a full-async search resolving null
  stays idle with no status text; each asserted on both sides with
  per-side window-error collection whose in-page rejection listener is
  removed in `finally`. The two empty-picker opens use the driver's
  explicit `allowEmpty` readiness opt-in.
- `rich-select-round6.spec.ts` — five round-6 differential gates: an empty
  one-shot picker cancels on the first Escape with the full event pair
  (both empty columns), a delayed resolving one-shot shows `Loading...`
  then the listbox with exactly two options and one edge call, a delayed
  rejecting one-shot shows Loading then hides with no `No matches` and one
  call, Escape while pending collapses without cancelling until a
  second Escape after settle, and Enter while a non-typing promise is
  pending is swallowed until settle (resolve → listbox/2, reject →
  presentation/0, editor retained, only `cellEditingStarted`); each
  asserted on both sides. `waitForLoading` polls at
  `[10, 20, 50]` ms so the ~80 ms pending window cannot be skipped. The
  shared driver's `startEdit` treats an empty `role="presentation"` frame
  as ready only for an INPUT combobox or an explicit `allowEmpty` caller,
  so populated DIV pickers always wait for the seeded
  `aria-activedescendant`; its scroll pager pages in overlapping
  half-viewport steps so widened fixtures never skip a virtualized column.
- `rich-select-round8.spec.ts` — six round-8 differential gates over the
  pending-window keyboard contract. The typing one-shot dialect
  (`allowTyping` without `filterListAsync`) has no fixture column, so the
  spec injects it through `setGridOption` from plain descriptors (the
  column and its `values` callback are assembled inside `evaluate`):
  Enter while Loading is swallowed on both a resolving and a rejecting
  typing one-shot (editor retained, only `cellEditingStarted`, then
  listbox/2 or presentation/0); a full-async picker fires no `values()`
  call on open and still commits Enter during its search-request Loading
  (the `!async` control); blind-typed printables replay at settle across
  a four-case matrix (single key, same-char cycling, multi-char prefix,
  no-match retention); a blind key on a rejecting one-shot settles empty
  safely; and a char-seeded open keeps its buffer when a blind key
  replays (`"b"` seed + queued `"s"` → `"bs"` no match retains Beta).
  Each gate is asserted on both sides.
- `rich-select-round9.spec.ts` — six round-9 differential gates over the
  Loading-window cancellation and char-seed input contracts, using the
  same injected-column technique: Escape-collapse while Loading voids
  blind keys before a reopen settles (Alpha), a key queued after the
  reopen still replays on its own (voided `b` + fresh `s` → SlowA), the
  pending char seed is voided the same way (Alpha), a char-seeded typing
  open shows the seed char while Loading and keeps it at settle with the
  highlight parked on Alpha, a Loading-time keystroke appends (`b`+`e`
  → `be`) without seeding the highlight, and Enter after that settle
  commits Alpha with no `cellValueChanged` (`valueChanged: false`).
  Each gate is asserted on both sides.
- `rich-select-round10.spec.ts` — six round-10 differential gates over
  the sync-vs-Promise char-seed boundary and the collapsed-Loading
  queue, using the same injected-column technique with four values
  modes (static array, sync callback, resolved Promise, delayed
  Promise): a sync static-array and a sync-callback typing char-seed
  both seed the fuzzy highlight at mount and commit it on Enter
  (`valueChanged: true`), a Promise char-seed — resolved or delayed —
  never re-searches at settle, a sync no-match seed clears the
  highlight to -1 and commits the opened value unchanged, and a
  printable key blind-typed while the picker is collapsed during
  Loading (with or without a char seed) stays queued and replays after
  ArrowDown reopens the popup. Each gate is asserted on both sides.
- `rich-select-round11.spec.ts` — six round-11 differential gates over
  keyboard navigation from a no-match cleared highlight, using injected
  static-array typing columns: ArrowUp and ArrowDown from the -1 state
  both park on the first option (the reference clamps instead of wrapping
  to the last row), a second ArrowUp clamps on that first row, PageDown
  runs the page math from -1 (row 4 of a ten-row four-visible list, then
  row 8) and PageUp clamps on the first row, and an empty no-match picker
  keeps no highlight under either arrow key. Post-keypress assertions poll
  `aria-activedescendant` because the reference republishes it
  asynchronously after the key event; ten-row virtual lists settle on the
  listbox role plus at least one mounted option row, since the reference
  briefly shows a row-less `presentation` container during the no-match
  seed and keys sent in that window fall through to grid scrolling.
  Each gate is asserted on both sides.
- `rich-select-round12.spec.ts` — nine round-12 differential gates over
  the scroll-reset and sub-row viewport contracts, using injected
  static-array columns: paging a 20-row typing list three pages deep and
  then clearing the highlight with a no-match key resets `scrollTop` to
  zero on both sides (persisting through Backspace and repeated
  no-matches), the next PageDown lands on row 4 without re-scrolling, a
  viewport shorter than one row (`valueListMaxHeight: 20`, 30 px rows)
  leaves PageDown inert from the -1 state while PageUp still parks the
  first option, page keys are no-ops on an in-bound highlight under that
  viewport, and four exact row-boundary heights (30/60/90/120) pin the
  `floor(maxHeight / rowHeight)` page steps (A0/B1/C2/D3) against the
  reference's 2 px-shorter rendered box. Each gate is asserted on both
  sides; the shared settle waits for a mounted option row, not just the
  listbox role, to close the reference's presentation-phase key race.
- `rich-select-round13.spec.ts` — eight round-13 differential gates over
  same-index scroll re-sync and the active-descendant viewport rule,
  using injected static-array columns: after a manual list scroll, every
  input or key that leaves the highlight index unchanged (a repeated
  no-match char, Backspace to empty, the first no-match char into an
  empty box, a clamped ArrowUp, and a matching char that re-announces
  row 0) still re-syncs `scrollTop` to the highlight on both sides, in
  both typing and non-typing pickers; the strict visibility boundary
  (a 30 px row keeps its active reference at scrollTop 29, loses it at
  30, and regains it on scroll-back with no keystroke) matches pixel
  for pixel; and the sub-row (`maxHeight` 20) Home/End alignment split
  is pinned side-explicitly (End J9: reference 270 / OpenGrid 280;
  Home A0: 10 / 0), and the following ArrowDown/ArrowUp sequence is
  pinned identically on both sides (B1 docks at 40, ArrowUp back to 0).
  Each gate is asserted on both sides, with listbox readiness polled on
  the outer container since no-match seeds legitimately publish no active
  option.
- `rich-select-round14.spec.ts` — nine differential gates over
  collapse-reopen state and the scroll-sync trigger surface, using
  injected static-array columns (including a plain
  `agSelectCellEditor` flavor): a manual scroll followed by Escape and
  ArrowDown reopen renders from the top with a valid active reference in
  the non-typing, typing and plain pickers (the pre-fix blank-window
  regression); typing caret/modifier keys (Shift, ArrowLeft/Right,
  Home, End) and non-typing modifier/Space/no-match keys leave the
  manual `scrollTop` untouched on both sides, while a matching
  type-ahead hit still re-docks; the plain select keeps its active
  descendant when the highlight is scrolled out of the non-virtualized
  viewport; and the two round-15 gates pin first-expand docking of an
  off-screen cell value (Germany at index 12, side-explicit 194/192
  offsets with a shared active row and active reference, via both
  ArrowDown and click) plus the click-collapse re-park across the
  click/Enter/Space reopen routes. Negative-key loops isolate each
  iteration with a double Escape (collapse then stop editing) and use
  Space-safe column ids. Each gate is asserted on both sides.
- `rich-select-round16.spec.ts` — five round-16 differential gates over
  popup repositioning and plain click-collapse state, using injected
  static-array columns: a manually scrolled list keeps its `scrollTop`
  through an outer window scroll in all three flavors (rich, typing,
  plain) and through a viewport resize that moves the popup; a printable
  reopen after a plain click-collapse cycles type-ahead from the seeded
  row (seed Apple, `a` → Apricot, never the stale Avocado slot); the
  type-ahead buffer is dropped at click-collapse (`b` then collapse then
  `a` resolves fresh, never as `ba`); and a plain empty list collapses on
  the first Escape and only exits the editor on the second. Each gate is
  asserted on both sides; the resize gate pins shared content facts
  because the popup-top split is the registered placement divergence in
  §7.
- `rich-select-round17.spec.ts` — four round-17 differential gates over
  plain-picker char seeding and param degradation, using injected plain
  `agSelectCellEditor` columns: a char-seeded open starts expanded on the
  seed row (`b` → Banana posinset 4, `a` → Apricot posinset 2, no-match
  `z` → Apple posinset 1) and Enter commits it with the
  started/changed/stopped triple; a click collapses a char-seeded open
  without re-parking; `allowTyping: true` on a plain select is ignored
  (the DIV field still opens the list on click); and empty-list Enter is
  pinned side-explicitly — the reference clears the cell with
  `cellValueChanged` plus `valueChanged: true` while OpenGrid preserves
  the opened value with only `valueChanged: false`, the §7 registered
  divergence. Each gate is asserted on both sides.
- `rich-select-round18.spec.ts` — four round-18 differential gates over
  the plain Tab contract and the preflight async gating, using injected
  columns: an expanded plain picker keeps the opened value on Tab after
  an arrow-key highlight move, and likewise after a char seed (no
  `cellValueChanged`, `valueChanged: false` on both grids); an expanded
  rich picker still commits the highlight on Tab (the flavor control);
  and a plain function source stamped with `allowTyping` +
  `filterListAsync` keeps preflight semantics — the reference's
  SelectCell editor rejects the function shape up front
  (`values.forEach` TypeError) while OpenGrid refuses cleanly on the
  sync-throw source and shows the `Loading...` phase for an 80 ms
  promise, identical to a flagless plain source. The first three gates
  filter events by the target column because the reference's
  next-cell-edit Tab behavior (registered in §8) emits an extra started
  event on the adjacent column.
- `rich-select-round19.spec.ts` — two round-19 side-explicit gates over
  the plain null-option seed split (§7), using an injected plain
  `agSelectCellEditor` on a field absent from every fixture row (an
  undefined cell on both grids; the OpenGrid fixture models no null-tag
  rows): the reference parks the open seed on the first option
  (posinset 1, `Alpha`) while OpenGrid parks on the explicit null row
  (posinset 2, empty label), and the follow-up Tab contract is identical
  — no `cellValueChanged`, `cellEditingStopped { valueChanged: false }`,
  the opened value untouched on both grids.
- `rich-select-keys.test.ts` — twenty-seven pure node-environment unit gates over
  `handleRichKeyDown` with fake events/contexts: Enter is swallowed only
  for `open && loading && !async` (the full-async picker, settled and
  collapsed picks still commit, including the typing one-shot
  resolve/reject distinction), printable keys while a one-shot list is
  loading are queued via `queuePendingChar` without touching the
  highlight or buffer, the Escape visibility rule collapses once on
  visible content but cancels directly against an empty popup, and
  Escape-collapse while Loading invokes `voidPendingSeed` exactly once
  while a settled-list collapse never invokes it, and a printable key
  on a collapsed picker queues while Loading (without reopening a rich
  picker, while a plain picker reopens and still queues) but is dropped
  once the list has settled. The next four gates pin the boolean
  scroll-sync signal: arrows, page keys, non-typing Home/End, a
  type-ahead hit and a reopen return true while modifiers, typing caret
  keys, expanded Space, no-match keys, Loading queues and typing/async
  printables return false, and the collapsed reopen contract is
  flavor-specific — a plain collapsed ArrowUp/Enter/Space reopens,
  re-seeds the highlight and returns true while a rich collapsed
  ArrowUp stays collapsed and returns false. Three more gates pin the
  collapsed plain printable path: type-ahead cycles from the freshly
  seeded index rather than the stale closure highlight, a miss still
  reports true because the picker reopened, and a Loading blind key is
  queued with the same true signal. The final two gates cover
  `highlightIsVisible`: a partially visible row stays active until its
  last pixel leaves the viewport (29 keeps, 30 clears), the bottom edge
  is tracked symmetrically, empty lists and sub-row viewports fall back
  to the configured height, and out-of-range indexes and zero-height
  viewports are rejected. The Tab flavor gates pin the round-18 split:
  an expanded plain picker calls `finish` with the opened value and
  never `commitHighlight`, an expanded rich picker still commits, and a
  collapsed picker of either flavor leaves Tab to native focus movement.
- `rich-select-preflight.test.ts` — four round-18 unit gates over the
  `preflightOneShot` plain-select async gating: a `select` descriptor
  carrying `async: true` still refuses a sync-throwing source, carries a
  delayed promise through the `initialLoading` gate and resolves a sync
  callback normally, while a `rich-select` descriptor (or a legacy
  untyped descriptor) with the flag keeps skipping the preflight.
- `rich-select-logic.test.ts` — pure unit gates over the fold, type-ahead
  FSM (including `replayPendingTypeAhead`: queued blind keys walk the
  machine in arrival order with cycling, no-match retention and
  char-seeded buffer continuation), fuzzy ranking diff matrix, highlight
  clamps, `highlightPick` null-vs-undefined commit rules, paging, virtual
  window, scroll clamp and the `preflightOneShot` skip/ready/pending/refuse
  branches (including single-call pending Promises, handled rejections,
  nullish normalization, primitive refusal, and the `initialLoading`
  pending gate: false after a settle drain and for ungated promises, true
  while a delayed promise is pending).
- `columns.test.ts` (compat) — pins the three-condition async translation
  gate, including the static-array and no-typing degradation branches.
