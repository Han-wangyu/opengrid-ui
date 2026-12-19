# Full-row editing (`editType: 'fullRow'`) parity notes

Behavioral baseline captured live against AG Grid 37.0.0 on the
`reference/full-row.html` fixture (dataset: `batchRows` eight body rows
r1–r8 — r7 missing `city`, r8 `city: null` — plus one pinned row per
container; columns `id` non-editable, `name`/`city` text, `score`
numeric, `upper` valueGetter-only). Probe sources:
`/tmp/fullrow-baseline.mjs`, `/tmp/fullrow-baseline2.mjs`,
`/tmp/fullrow-baseline3.mjs` (27 scenarios, zero page errors),
`/tmp/fullrow-raw-keys.mjs` (raw own-key census),
`/tmp/fullrow-missing-field.mjs` / `/tmp/fullrow-missing-field2.mjs`
(missing-field coercion matrix). This file is the behavior contract
OpenGrid re-implements clean-room; no vendor source is copied.

## 1. Activation surface

- The grid option is `editType: 'fullRow'`. With it, one editing session
  covers a whole row instead of a single cell.
- Start paths, all observed:
  - double-click any cell of the row, **including a non-editable cell**
    (G3: dblclick on `id` still starts the row session; focus stays on
    the non-editable cell DIV, no input is created for it);
  - `Enter` or `F2` on a focused cell (G4/G5);
  - a printable character on a focused cell starts the session and seeds
    that cell's editor, replacing its content (G6: `x` → input value
    `x`);
  - API `startEditingCell({ rowIndex, colKey, rowPinned? })`.
- A single click never starts a session (A4). What a click does to an
  already-active session follows the unified numeric-row-index rule in
  §6 — the start origin is not a factor. Clicking a cell inside the
  already-editing row always keeps the session alive and only moves
  focus between its editors, emitting no events (H4). The caret then
  sits at the browser's native click position inside the target input
  (left-edge click lands at offset 0, a right-side click at the text
  end); neither grid forces a placement. A 1px-resolution geometry
  probe showed both grids track their own native caret curve with zero
  mismatched offsets — cross-grid pixel differences are theme geometry
  only (font, padding, input width), gated on the equal extremes in F47.
- Starting a session while another row is active first **commits the
  prior row with its pending edits** (full commit sequence, H6) and then
  starts the new row. There is never more than one active row session.
- While no session is active, cells are a keyboard-navigable focus
  surface (probes `m7-kb.mjs`/`m7-kb2.mjs`, `m7-clamp.mjs`,
  `m7-header-down.mjs`):
  - `ArrowRight`/`ArrowLeft` move cell focus across visible columns with
    clamping at both ends, staying inside the current container;
  - `ArrowDown`/`ArrowUp` walk one full roving chain — **header cell ⇄
    pinned-top rows ⇄ body rows ⇄ pinned-bottom rows** — crossing every
    container boundary and clamping only at the absolute ends. Header
    `ArrowDown` lands on the pinned-top last row when pinned rows exist,
    otherwise body row 0; body row 0 `ArrowUp` reverses that path;
    body-last `ArrowDown` enters the pinned-bottom container. Horizontal
    arrows never leave the header/container they start in;
  - `Enter`/`F2` start a row session even on a non-editable cell (focus
    stays on its DIV); a single printable character starts AND seeds the
    editor only when the cell is editable — non-editable cells ignore it;
  - v37 marks every cell/header cell `tabindex="-1"` permanently and
    puts `tabindex="0"` on row elements; OpenGrid keeps the standard
    roving-tabindex grid pattern (one anchor cell at `0`, the rest
    `-1`). Tab *order* differs structurally; observable focus movement
    and every keyboard-start behavior match, and the differential gates
    assert behavior rather than tabindex internals.

## 2. Start event and DOM contract

- Event order on start: one `rowEditingStarted`, then one
  `cellEditingStarted` per editable column in column order. Editable
  columns include valueGetter-only columns (`upper` gets an editor and
  start/stop events); `editable: false` columns (`id`) get neither.
- DOM facts:
  - the row container gains an editing row class (v37
    `ag-row-editing`), keyed by `row-id`; pinned rows keep their
    `t-0`/`b-0` `row-index` convention;
  - one input per editable cell: `type="number"` for numeric fields,
    `type="text"` otherwise, `aria-label="Input Editor"`;
  - initial focus lands on the requested column's input; when the
    request targets a non-editable cell, focus stays on its DIV;
  - a missing field renders an empty input (undefined and null cells
    alike, A2 r7).
- Pinned top and bottom rows support the identical contract; events
  carry `rowPinned: 'top' | 'bottom'` (G1/G2/H7).

## 3. In-row keyboard navigation

- `Tab` moves focus across the editable inputs in column order. On
  leaving the last editable input, native focus first visits the
  non-editable cell DIV(s) in DOM order; the next `Tab` ends the current
  row session (commit, `valueChanged:false` when untouched) and opens
  the next row's session, with its first editable input focused (H3).
- `Shift+Tab` is the exact reverse: from the first editable input it
  visits the non-editable DIV, then crosses to the **previous** row's
  last editable input (H2).
- Every keyboard row crossing is its own gesture: no matter how the
  outgoing session started (API `startEditingCell` or a pointer/keyboard
  gesture), the row opened by `Tab`/`Shift+Tab` — mounted or revealed
  from outside the mount window — always has gesture origin and updates
  the focused-cell row index. A later pointer click on another body row
  therefore commits and closes it under the unified §6 rule
  (probes M1–M4/E3/E4, gate F29).
- Row order for keyboard crossings follows the render order: top pinned
  → body rows → bottom pinned. `Tab` past the last body row opens the
  bottom-pinned row session (H1). At either absolute boundary no next
  row exists, so when native focus would leave the grid (after the
  pinned row's own non-editable DIV) the current session first commits
  and closes — 4× `cellEditingStopped` + `rowEditingStopped`, editors
  torn down — and focus leaves the grid only afterwards. `Shift+Tab`
  out of the top-pinned row behaves symmetrically.
- `Enter` from any editor in the row commits the whole row once (G9:
  middle editor still produces one row-level sequence).
- `Escape` cancels the whole row (see §5).

## 4. Commit sequence and value semantics

On commit (`Enter`, `stopEditing()` with no argument, focus loss to
another row via click, or a Tab/Shift+Tab row crossing), in strict order:

1. one `cellValueChanged` per **field-backed** column whose editor value
   changed, in column order — valueGetter-only columns never emit this;
2. one `cellEditingStopped` per editable column in column order. Its
   `valueChanged` reflects that editor's own before/after comparison, so
   a changed getter-only editor reports `vc:true` even though nothing is
   written (G7). Stopped events always carry own-enumerable `oldValue`,
   `newValue` and `value`; each is `undefined` (rather than the key being
   absent) for an untouched missing field;
3. one `rowValueChanged` if **any** editor changed, including a
   getter-only-only change (G7);
4. one `rowEditingStopped`.

A commit with no edits emits the four `cellEditingStopped`
(`vc:false`) plus `rowEditingStopped` only — no `cellValueChanged`, no
`rowValueChanged` (C3).

Value coercion facts:

- emptying a text input commits `null`, not an empty string (G11);
- a numeric input blocks non-numeric typing natively; committing it
  empty yields `null` (G10, `score` 60 → null with `cellValueChanged`);
- the row data object is never mutated for a valueGetter-only column
  regardless of its editor content (G7 data snapshot).

Missing-field (`baseline === undefined`, r7.`city`) matrix, re-verified
live across untouched / focused / typed / type-then-cleared paths with
raw `hasOwnProperty` censuses (probe `/tmp/m7-missing-raw.mjs`,
`/tmp/m7-raw-oldvalue.mjs`):

- an empty editor over a missing field stays **undefined**: no row key
  is written and `changed` is false. Typing into the field and clearing
  it back to empty is indistinguishable from never touching it;
- an untouched missing-field `cellEditingStopped` still carries all
  three value keys own-enumerable — `oldValue`, `newValue` and `value`
  are each present but `undefined`, alongside `valueChanged: false`.
  This holds regardless of which cell opened the session;
- typing a real value emits `cellValueChanged` with an own-enumerable
  **but undefined `oldValue`** (`newValue`/`value`/`newRawValue` hold
  the typed text), and the row gains the key on commit; its stop event
  likewise keeps an own-undefined `oldValue` with `newValue`/`value`
  set;
- contrast an explicit `null` baseline (r8.`city`): the untouched stop
  carries the full triple with all three values `null`;
- `cellEditingStarted` always carries a `value` own key, present but
  `undefined` for a missing field.

## 5. Cancel semantics

`Escape` and `stopEditing(true)` cancel:

- one `cellEditingStopped` per editable column, all
  `valueChanged:false`. Each event keeps own-enumerable `oldValue`,
  `newValue` and `value` keys: `newValue` is present but **undefined**
  (the key-shape difference vs a commit, whose `newValue` holds the
  typed value), while `oldValue`/`value` anchor at the opened baseline
  — all three are present-but-undefined for a missing field (C4/F2,
  raw-keys census + missing-field probe F/I);
- one `rowEditingStopped`;
- no `cellValueChanged` / `rowValueChanged`; row data stays untouched,
  even when the cancelled editor had been typed into.

## 6. Pointer teardown matrix and focus-loss behavior

**Round-5 correction.** Earlier rounds modeled teardown as an origin
fork ("API sessions are permanently sticky"). Live isolation against
37.0.0 (`fullrow-r1-origin-rule.mjs`, seven fresh-page scenarios)
falsified that: v37 runs ONE unified rule comparing the numeric row
index of the previously focused cell against the clicked cell's row
index. `startEditingCell` never writes the focused-cell slot, so an API
session only *looks* sticky on the first click of a fresh page (the
predecessor slot is null). After any real cell focus exists, later
different-index clicks commit regardless of how the session started.

The unified rule (product mirror: a single `focusedRowIndexRef` shared
by the focus hook and the row-editing controller):

- capture the predecessor row index **before** the click updates it;
- `null` predecessor (no cell ever focused) → survive;
- same numeric `rowIndex` → survive, even across body/pinned-top/
  pinned-bottom containers and even when the row identity differs;
- any different numeric index → commit on the commit channel;
- API `openRow` never writes the predecessor; gesture starts, pointer
  cell focus and keyboard navigation do. `origin === 'api'` is retained
  only for the same-row restart contract (F22/F25).

Evidence: C2 (API start → same-row click → other-row click commits),
I2 (cell focus → API start → other-row click commits), I1 (fresh-page
first click survives, second commits), gesture-to-API and the C1
same-index positive control all match byte-for-byte; gated as F32. The
10-scenario gesture matrix `fullrow-r1-pinned-matrix.mjs` and the five
API `fullrow-r1-pinned-matrix-api.mjs` combinations (all single
fresh-page clicks, which the unified rule predicts to survive) remain
PARITY (gates F12/F31).

Session behavior by gesture:

- **Gesture-started** (dblclick, `Enter`/`F2`, printable seed):
  - pointer-down on another **body** row commits the active row with the
    full commit sequence (including pending edits) and leaves focus on
    the clicked cell DIV; no new session starts from a single click
    (M4/M5/GH4, D1);
  - pointer-down across the body/pinned boundary follows the numeric
    `rowIndex`-only rule above — the container (body, pinned top, pinned
    bottom) is ignored. Focus moves to the clicked cell DIV either way
    (K4, gates F12/F31);
  - a gesture session started ON a pinned row follows the same
    index-only rule. When it commits, the four stops carry
    `newValue` equal to each baseline and no value events fire on an
    untouched row; with a draft, the full
    `cellValueChanged`/`rowValueChanged` sequence persists it
    (probes `fullrow-r1-cancel.mjs` E/G, G6/K3/K4);
  - pointer-down on a **column header** ends the session through the
    same commit channel (probe B/C), never the cancel one: untouched
    stops keep their baseline `newValue`; typed drafts are persisted
    with the full value-event sequence. Native focus lands on the
    clicked header cell itself (header cells are `tabindex="-1"`,
    probe `m7-focus-detail.mjs` T4). Re-verified in
    `m7-header-ref.mjs`: the header rule covers sessions of either
    origin. Earlier notes called these pointer teardowns "cancels": an
    untouched commit and a cancel both emit five stopped events with no
    value events, and only the own-enumerable `newValue` (baseline vs
    `undefined`) separates them;
  - pointer-down on the empty grid surface below the rows is a no-op
    (P3).
- **API-started** (`startEditingCell`): identical teardown rule — the
  predecessor focused-cell index alone decides. On a fresh page the
  first cell click has a null predecessor and survives; once any cell
  focus exists, a different-index click commits with the full five
  stopped events (`fullrow-r1-origin-rule.mjs` C2/I2/I1). A **dblclick**
  still retargets too: the API row commits with the full sequence and
  the dblclicked row opens its own session (K2).
- Header cells only roam focus: `Enter`/`F2`/printable characters on a
  focused header never start a session (editors stay 0,
  `m7-header-kb-ref.mjs`); header `ArrowUp`/`ArrowDown` follow the
  cross-container chain in §1.
- Lifecycle events dispatch on a **later task** than the DOM change, and
  v37 editor DOM also unmounts asynchronously after `Escape`. Driving
  `startEditingCell` in the same task as an `Escape` leaves the
  reference grid with `rowEditingStarted` events but no mounted editors
  (a same-row click then lands on the bare cell DIV). Differential
  sequences wait for the editor count to reach zero before re-starting;
  this is a harness timing rule, not a product contract
  (`m7-f14-probe.mjs`).
- Same-row pointer-downs at the same numeric index never end a session;
  they only move focus (H4c/H4d/GH1–GH3). After a mid-session data
  reorder, the active row can sit at a new index: clicking it there is
  then a different-index teardown and commits, on both grids
  (`fullrow-r1-origin-rule.mjs` reorder case, gate F35).
- On the non-editable DIV of the active row, `Enter` commits and `Tab`
  moves to the first editor, but `Escape` is a **native no-op** there —
  only the editor inputs own cancel (P2).
- When a click survives (same index, different container/row) native
  cell focus sits on a non-active cell: `Enter`/`F2`/printable there
  routes through the normal open path, which commits the old row with
  the full value sequence and immediately opens the focused row fresh
  (`rowEditingStarted` + four `cellEditingStarted`), persisting any
  draft. Gate F33.
- The `Delete`/`Backspace` cell-clear shortcut on a non-editing focused
  cell is a separate grid feature: it emits `cellValueChanged` +
  `rowValueChanged` without any editing events (H5) and is out of scope
  for this task's editor contract.

## 7. Registered boundaries (revisit during implementation triage)

- Exact CSS class names and ARIA labeling will use OpenGrid `og-`
  identifiers in product code; the differential gates compare semantic
  roles/order/events, not vendor class strings.
- `singleClickEdit` and `stopEditingWhenCellsLoseFocus` option variants
  are not in the baseline fixture; add dedicated probes before
  implementing if the compat layer exposes them.
- Cell editor components beyond the plain text/number input (select,
  rich select, custom editors) inside a full-row session need a
  composition check against the existing single-cell editor hosts once
  the core session model exists.
- Tab-order/focus-containment structure (see also §1): the reference
  grid routes keyboard focus through tab-guard elements and header/body
  regions that never release focus on internal `Tab`, so a
  boundary-exit `Shift+Tab` after committing the top-pinned row lands
  on a header cell still inside the grid. OpenGrid has no tab-guard
  region layer; the same keystroke commits the identical event/data
  sequence but native focus leaves for `document.body`. All internal
  chrome buttons (resize handle, column grip, sort, row grip, tree
  toggle/retry) carry `tabindex="-1"`, matching the reference chrome,
  so the divergence is only the region-routing layer, not stray
  tabbable controls. A full tab-guard implementation is a separate
  focus-architecture milestone, not an M7 editing change.
- Editing-row mount lifetime under virtualization (round 5): v37 keeps
  the full-row editor DOM mounted while the row is scrolled out of the
  viewport (`editorsAt35: 4` in `fullrow-r1-virt-ext-focus.mjs`);
  OpenGrid virtualizes the editing row away and remounts it on scroll
  back (`editorsAt35: 0`). The user-observable contracts nevertheless
  match: an element outside the grid holding focus keeps it across the
  whole scroll cycle (single-use focus-claim gate, F34), session state
  and drafts survive remount, and every start/stop/data sequence is
  identical. Closing the mount-count gap needs an always-mounted
  editing-row overlay render path in `grid.tsx` (today only
  `visible.rows` render in `.og-body`); tracked here rather than bolted
  onto the row-editing controller.
- Header `Enter` sort while a session survives on another row (round 7,
  M5b): with focus roved onto a sortable column header, v37's `Enter`
  runs the column sort and that teardown commits the active session
  (five stop events, editors 0). OpenGrid columns are not yet
  sortable from the keyboard — the header sort control is a clickable
  `.og-sort` button only — so `headerKeyDown` swallows `Enter` and the
  session survives. `Escape` on a header is a session-preserving no-op
  on both grids. Closing this needs keyboard-driven column sorting, a
  separate header-interaction milestone rather than an editing change.
- Column-removal teardown during a full-row session (round 7, cases
  E/N): replacing `columnDefs` so the *edited* column disappears makes
  v37 cancel the whole session (four `cellEditingStopped` +
  `rowEditingStopped`, drafts discarded); removing a non-edited column
  is partial — the surviving editors stay mounted and only the removed
  column emits one `cellEditingStopped`. OpenGrid currently keeps the
  full session alive across both (its model-commit seam in §9 tracks
  row identity only). Implementing this needs column-def identity
  diffing inside the same option-commit seam; registered until a
  column-model milestone lands.
- Position-anchored editor restart after a mid-session reorder (round
  8, probes `F1`/`F2` in `/tmp/m7-r8-verify.mjs`): v37's full-row
  editor surface is anchored to the viewport row slot, so reordering
  the edited node to another index leaves four mounted editors with
  every draft intact and zero events, but DOM focus parks on the cell
  DIV at the *old* slot (now occupied by a different row); pressing
  `Enter` then commits the moved node at its new index and immediately
  starts a fresh session on whatever row now occupies the old slot.
  OpenGrid's session is identity-bound (`session.rebind`) and follows
  the node to its new index, so focus stays in the moved row's input
  and `Enter` simply commits and stops. Pointer commit after reorder
  (F3) and every event/data payload match on both sides; only the
  position-anchored restart and its post-Enter second session differ.
  The same anchoring divergence also flips `Escape` after a reorder
  (round-8 probe N5, re-verified round 9 with
  `/tmp/m7-n5-reorder-verify.mjs`): after moving the edited row
  0 → 7, v37 still shows four mounted editors but DOM focus sits on a
  non-editing cell DIV at the old slot, so `Escape` is a native no-op
  — zero events, four editors remain; OpenGrid keeps focus inside the
  moved input at index 7, so `Escape` cancels normally with four
  `cellEditingStopped` + one `rowEditingStopped` at `rowIndex: 7`.
  This is another expression of the same boundary, not an independent
  controller defect. Closing this needs a viewport-slot editor host
  rather than a node-bound session — a separate row-rendering
  architecture change.
- Seam-cancel focus landing (round 8, probe `B` in
  `/tmp/m7-r8-verify.mjs`; **closed in round 9, gate F63**): when a
  row-model commit cancels the session from outside React (edited id
  replaced in its own container), v37 restores DOM focus to the cell
  DIV at the last editor position. The external-teardown subscription
  in `row-editing.tsx` now parks the roving cursor through
  `rememberFocus` on that DIV, but only for a raw engine teardown: an
  `interactiveRef` latch marks hook-driven `commit()`/`cancel()`
  (Tab crossings, pointer, Enter, Escape, API `stopEditing`), whose
  own park-back must not be rerouted. A follow-up `ArrowDown` now
  roams to the next row's same-column DIV on both grids. Grid
  destroy never reaches this path: it calls the session's silent
  `reset()`, which releases state without bumping subscribers, so
  the teardown subscription — and therefore `rememberFocus` — never
  runs at all; the root unmount immediately afterwards is a second
  line of defense rather than the primary one (F26/F28 confirm).

## 8. Round-1 edge contracts (live re-verified against 37.0.0)

These contracts were captured with the `fullrow-r1-*` differential
probes; every item is asserted by gated Playwright specs F19–F39
(round-6 contracts below add F36–F39).

- **Numeric seed rules.** A printable digit on a focused numeric cell
  seeds the number input (`5` → box value `"5"`). A single non-digit
  character opens the box **empty** (number inputs reject it) and an
  Enter commit then writes `null` with the normal `cellValueChanged`
  sequence. Through the API, a multi-character `key` on a numeric cell
  is ignored entirely and the baseline text stays (`"abc"` → `"10"`),
  while a single `"."`/`"-"`/`"e"` opens an empty box.
- **Zero editable columns.** When no column is editable, both
  `startEditingCell` and a dblclick are refused outright: no editors
  mount and no lifecycle events fire (not even a ghost
  `rowEditingStarted`).
- **API retarget of the active row always restarts.** Calling
  `startEditingCell` for the row already being edited — with or without
  a `key` — runs the full teardown (four `cellEditingStopped` +
  `rowEditingStopped`) and reopens the row fresh
  (`rowEditingStarted` + four `cellEditingStarted`). A same-row
  *gesture* (pointer) still only moves focus and emits nothing; the
  fork is the call origin, not the presence of a key.
- **IME composition.** A composing `input` event while
  `isComposing` is active must not touch session state; the committed
  text flushes on `compositionend`, so Enter afterwards persists the
  composed text (`你好`) with the standard value-changed sequence.
- **Mid-session `destroy()`.** Destroying the grid while a full-row
  session is active emits exactly one `rowEditingStopped` — no
  per-editor stops, no value events — and every draft is discarded with
  the session. (The batch-edit host keeps its own silent-teardown
  contract, which is the observed behavior there.)
- **Tab crossing into a virtualized-out row.** Tab past the last
  mounted body row reveals the target row, parks the crossing until it
  mounts, and then opens a fresh session on it with a
  `rowEditingStarted` carrying the new row index; focus never falls
  back to `document.body`. The full-row model reads the target through
  a whole-data accessor, so the reveal opens the session inside the
  same task as the outgoing commit: the stop and start events land in
  one macrotask batch, observable as
  `["stop","start","stop:micro","start:micro"]` microtask-sentinel
  ordering identical to the reference grid on both sides (E5).
- **`cellValueChanged` own-key census.** On a field that the row object
  is missing (r7.`city`), the value-changed event still carries
  `oldValue` as an own-enumerable key whose value is `undefined`,
  alongside own-enumerable `newValue`/`newRawValue`/`value`/`source`.
- **Teardown channel split (pointer vs keyboard/API).** Only `Escape`
  and `stopEditing(true)` use the cancel channel (`newValue`
  own-enumerable but `undefined`, drafts discarded). Every pointer
  teardown — column header pointer-down for either origin, and a
  gesture pinned-row session crossing to a body cell — uses the commit
  channel: untouched editors stop with `newValue` anchored at the
  baseline (so no value events fire), while drafts run the full
  `cellValueChanged` → per-editor stops → `rowValueChanged` →
  `rowEditingStopped` sequence and persist. Seven-scenario differential
  probe `fullrow-r1-cancel.mjs` (each scenario on a fresh page, since a
  header click also sorts on the reference grid and would otherwise
  reorder the dataset) reports PARITY A–G on both grids. The drafted
  header and pinned→body commits are also gated inside F12/F13, which
  force a real remount per scenario because a repeat `goto` on the
  hash-routed OpenGrid fixture is otherwise a same-document no-op.
- **Absolute-boundary Tab commits.** With no next row to open, `Tab`
  out of the bottom-pinned row and `Shift+Tab` out of the top-pinned
  row commit and close the session first (four `cellEditingStopped` +
  `rowEditingStopped`, editors torn down) and only then let native focus
  leave the grid.
- **Reentrant `destroy()` inside a queued listener.** A listener that
  calls `api.destroy()` while the event batch is flushing fires exactly
  once: the single snapshotted `rowEditingStopped` is delivered, the
  reentrant destroy is a no-op, `isDestroyed()` becomes true and no
  exception or page error escapes (F28, differential against 37.0.0).
- **Gesture-origin keyboard crossings (round 3).** An API-started
  session crossed with `Tab` opens the next row as a gesture session,
  so a pointer click on a third body row commits and closes it with the
  untouched-stop sequence (four `cellEditingStopped` +
  `rowEditingStopped`), on both mounted and virtualized crossings
  (M1–M4/E3/E4, gate F29). The earlier "API-sticky across reveals"
  reading was corrected: live v37 makes every keyboard crossing its own
  gesture.
- **Public `dispatchEvent` carrier contract (round 3).** The public
  bus accepts plain objects `{ type, ... }` and DOM `Event` instances
  alike and stamps `api` then `context` onto the carrier in place
  before queueing, even with zero listeners; own-key order is
  `type`, payload keys, `api`, `context`. Raw assignment on a bad
  receiver reproduces the native `TypeError` wording exactly (`null`/
  frozen object/primitive). After `destroy()` the call is a fully inert
  no-op — no stamping, no throw, no delivery (P1–P4 plus contract and
  post-destroy probes).
- **Option callbacks resolve at flush time (round 3).** An `onXxx`
  handler replaced or cleared via `setGridOption` in the same turn
  before the macrotask flush is re-resolved by option key: only the
  replacement runs, a cleared handler runs nothing, and a destroyed
  grid skips it entirely. API listeners keep their dispatch-time
  snapshot; only the option channel is lazy (B6/V3).
- **Internal chrome removed from the tab order (round 3).** Resize
  handle, column move grip, sort button, row grip and tree
  expand/retry controls all render with `tabindex="-1"`, matching the
  reference grid's non-tabbable chrome; before the fix a boundary
  `Shift+Tab` could land native focus on the resize button where the
  reference lands on a cell/header DIV. The remaining region-routing
  difference is registered in §7.
- **Focus survives re-renders inside an active session (round 4).**
  The non-editable active-cell DIV mounts through the same stable
  per-column ref callback as the editable inputs; a fresh inline ref
  reattached on every render and called `.focus()` on mount, which
  stole native focus back to the opening cell after the first
  keystroke (dblclick non-editable `id` → click `name` → typing left
  only the first character in the box, ref probe
  `fullrow-r1-focus-steal.mjs` case A). A same-row pointer-down now
  also moves the logical focus column, so a `Tab`-crossed session
  focused on `id` can be cancelled with `Escape` after clicking an
  editor (case B), and an externally focused element keeps focus
  across option-driven re-renders (case T3). Gate F30.
- **Index-only gesture teardown across containers (round 4).** The
  earlier container-aware rule ("pinned clicks never tear down;
  pinned→body always commits") diverged from v37: gesture teardown
  compares only the numeric `rowIndex`, per the 10-scenario
  `fullrow-r1-pinned-matrix.mjs` matrix (gate F31).
- **Unified predecessor-index teardown (round 5).** The round-1/round-4
  "API-started sessions remain sticky across every container/index
  combination" reading was falsified by fresh-page isolation: v37 keeps
  one focused-cell row-index slot that `startEditingCell` never writes,
  so API stickiness only exists before the first real cell focus. C2,
  I2, I1 (two clicks), gesture-to-API all commit once a predecessor
  differs; the C1 same-index control and every first fresh-page click
  survive. The origin field survives only as the same-row API restart
  discriminator (F22/F25). Gate F32, probe
  `fullrow-r1-origin-rule.mjs` (7/7 PARITY).
- **Enter on a surviving non-active cell (round 5).** A same-index
  cross-container click leaves the session alive with native focus on a
  non-active cell; `Enter` there emits the full commit sequence
  (including `cellValueChanged`/`rowValueChanged` for the draft) and
  then opens the focused row with a fresh start sequence, persisting
  the draft. Gate F33.
- **Single-use focus claims and virtual-scroll focus theft (round 5).**
  Every intentional focus move (session open, in-row Tab, same-row
  pointer, keyboard crossing) arms exactly one focus claim; editor mount
  callbacks and focus effects only call `.focus()` while consuming a
  fresh claim. A virtual-scroll unmount/remount and option-driven
  re-renders therefore cannot reclaim focus held by an element outside
  the grid, and drafts survive the remount cycle. The remaining
  mount-count difference is registered in §7. Gate F34, probe
  `fullrow-r1-virt-ext-focus.mjs`.
- **Reorder moves the teardown index (round 5).** Reversing `rowData`
  mid-session relocates the active row; clicking it at its new numeric
  index is a different-index teardown and commits on both grids, even
  though the row identity is unchanged. Gate F35.
- **No stale focus claim on same-column re-gestures (round 6).** A
  pointer-down or dblclick on the already-focused column of the active
  row flips no focus state, so it must not arm a focus claim: an armed
  but unconsumed claim was later spent by a virtual-scroll remount,
  stealing native focus back from an element outside the grid. Claims
  arm only on a real column change; the single-use gate otherwise keeps
  its round-5 semantics. Probes `fullrow-agy-r6-focus-claim.mjs`
  (C1/C2/C8) and `fullrow-agy-r6-extra.mjs` (E1), gate F36 including a
  40-row virtual-scroll cycle.
- **Surviving-cell arrow matrix (round 6).** While a session lives on
  another row, arrow keys driven from the roving focused cell follow a
  fixed contract: a vertical arrow to a DIFFERENT numeric row index
  commits with the full stop sequence (including `cellValueChanged` for
  a dirty row) and roves DOM focus onto the target cell DIV; the same
  numeric index survives even across body/pinned containers; horizontal
  arrows roam cell-DIV focus without committing; a vertical arrow
  landing inside the active editing row's own cell re-focuses that
  editor natively, preserving its existing selection when the input was
  focused before (round-7 `'keep'` contract, §9) and leaving the
  browser-default caret-at-end only on a never-before-focused input; an
  `ArrowUp` that reaches a header with no pinned-top row keeps the
  session and focuses the header DIV; clamping at either absolute end
  is a no-op. Probes `fullrow-r1-r6-keyboard.mjs` (B1–B7) and
  `fullrow-r1-r6-edge.mjs` (C1–C5), gates F37/F39, re-gated F40–F47.
- **Entry selection matrix and the F2 caret-end contract (round 6).**
  Selection per entry path, measured live: dblclick, `Enter`, API
  `startEditingCell`, `Tab` and `Shift+Tab` select the whole editor
  text `[0,n,n]`; a printable seed and an API call carrying `key` place
  the caret right after the seed `[1,1,1]`; `F2` opens with the caret
  parked at the text end and no selection `[n,n,n]`. A same-row click
  into another editor does not force a placement: the caret follows the
  native browser click position (see §1, round-7 S6 geometry probe).
  Probe `fullrow-r1-r6-keyboard.mjs` A1–A9, gate F38; the entry paths
  were re-verified and re-gated as F40–F47 in round 7 after the
  three-state refactor.
- **One caret-end column ref feeds every focus path (round 6;
  superseded in round 7).** The round-6 controller held a single
  `caretEndColumnRef` naming the column whose next focus claim parked
  at the text end. Round 7 replaced it with the three-state
  `focusSelectionRef` model in §9 (`'all' | 'end' | 'keep'`), which
  subsumes the F2/seed end-parking semantics and adds native
  selection-preserving retargets. The underlying reason for a single
  controller-level fact source still holds: all three claim
  consumption paths — editor mount ref callback, controller focus
  layout effect, `RowCellInput` layout effect — read controller state
  instead of trusting DOM dataset flags, because memoized row
  renderers can skip re-rendering on a same-row keyboard retarget,
  leaving the editor element's dataset stale.

## 9. Round-7 contracts (live re-verified against 37.0.0)

Round 7 replaced the round-6 boolean caret-end flag with a three-state
selection model and added the row-identity teardown seam. AGY probes
`fullrow-agy-r7-caret-selection.mjs` (S1–S12),
`fullrow-agy-r7-arrow-matrix.mjs` (M1–M7),
`fullrow-agy-r7-verify-diffs.mjs` (V1–V5),
`fullrow-agy-r7-claim-and-edge.mjs` (G1–G4); the 14-case identity
matrix was run dual-side from `/tmp/m7-full-matrix.mjs`. Differential
gates F40–F47, unit tests in `create-grid.test.ts` and
`find/find-controller-row-model.test.ts`.

- **Three-state focus selection.** The controller owns one
  `focusSelectionRef: 'all' | 'end' | 'keep'` consumed by the next
  focus claim only:
  - `'all'` (the default, restored by every `clearActive` and every
    in-row `Tab`/`Shift+Tab`): `input.select()` → `[0,n,n]`;
  - `'end'`: `setSelectionRange(n,n)` — used by `F2` opens and by
    single-character seeds (printable gesture or API `key`), where the
    observed caret sits right after the seed `[1,1,1]`;
  - `'keep'`: native `.focus({ preventScroll: true })` with no
    selection mutation — used when a keyboard arrow retargets an
    input already in the DOM. A previously focused input keeps its
    exact prior range (e.g. `[0,0,3]`); a never-before-focused input
    receives the browser's default caret-at-end. Number inputs reject
    `setSelectionRange`, so `'end'`/`'keep'` take the native-focus
    path, but `select()` still works on them: the `'all'` path selects
    all and typing replaces (round-8 F56 correction).
- **Entry-path selection matrix (re-verified).** Dblclick, `Enter`,
  keyless API `startEditingCell`, `Tab` and `Shift+Tab` select all
  `[0,n,n]`; a printable seed and an API call carrying a single-char
  `key` place the caret after the seed `[1,1,1]`; `F2` parks at the
  end `[n,n,n]`.
- **Modifier contracts (round-8 corrected).** From idle every modified
  `Enter`/`F2` chord still opens the editor — `Control+Enter`,
  `Meta+Enter`, `Alt+Enter`, `Shift+Enter` and the four modified `F2`
  chords all open (select-all), `Control+Enter` included. During an
  active session `Enter` commits with `Shift`/`Alt` held but is
  suppressed with `Control`/`Meta`, and every `Escape` chord cancels
  regardless of modifier (M1/M2 matrix, 24/24 PARITY). Printable
  characters still obey the modifier guard —
  `Control+q`/`Meta+q`/`Alt+q` open no editor at all.
- **Multi-character API keys are ignored on every column type.**
  `startEditingCell` seeds a draft only when `key.length === 1`. A
  multi-char `key` on a text column leaves the baseline text intact
  with select-all (`'abc'` on `city` keeps `"London"`, `[0,6,6]`);
  numeric columns reject every non-digit seed — a single non-digit,
  including `"."`/`"-"`/`"e"`, opens an empty box (commit writes
  `null`), matching the §8 rule; only a single digit seeds the draft.
- **Seeded columns re-select all after a Tab round trip.** Because the
  end-park state belongs to the opening claim rather than to the
  column, `Tab` then `Shift+Tab` back to a seeded editor selects all
  `[0,1,1]` on both grids (F42); the round-6 permanent `seeded`
  dataset flag is gone.
- **Active-row non-editable DIV owns the full arrow contract.** On the
  non-editable cell DIV of the editing row, arrow keys route through
  the same `cellKeyDown` path as ordinary cell focus: a horizontal
  arrow roams into the row's first editor (no events, `'keep'`
  selection), a vertical arrow commits/crosses per the §6/§8 matrix
  (F40, F46). `Enter` still commits and `Escape` stays a native no-op
  on the DIV.
- **Pointer placement is native, never forced.** Same-row editor clicks
  place the caret at the browser's native click offset; the 1px-
  resolution curve probe matched each grid against its own native
  baseline input with zero offset mismatches. F47 asserts only the
  cross-side-equal extremes (far-left `[0,0,n]`, far-right `[n,n,n]`);
  mid-input pixel differences are theme geometry (see §1).
- **Row-identity teardown on model option commits.** A `setGridOption`
  /`updateGridOptions` commit touching a row-model key
  (`rowData`, `pinnedTopRowData`, `pinnedBottomRowData`) cancels the
  active full-row session **only when the edited row node's
  `getRowId` identity disappears from its own container** (the
  container matching the session's `rowPinned` placement). The seam
  fires between engine prepare and event flush
  (`FindController.onRowModelCommit`, consumed in `create-grid.ts`),
  and cancellation emits the standard cancel sequence — four
  `cellEditingStopped` (`valueChanged:false`) + `rowEditingStopped`,
  drafts discarded, no value events, row data untouched. The 14-case
  live matrix:
  - survive silently (4 editors, no events): same-id data swaps even
    with mutated values, row reorder, same-reference `rowData`,
    changes confined to the other pinned/body container, identical
    `columnDefs`, and added columns;
  - cancel: the edited row's id replaced in its own container, or a
    pinned container replaced with all-new ids;
  - column *removal* is a separate mechanism, not row identity:
    removing the edited column cancels fully (case E), removing a
    non-edited column tears down just that editor (case N). OpenGrid
    does neither yet — registered in §7.
- **Pinned-data zombie sessions are closed.** Before the seam,
  replacing pinned data unmounted the editor DOM while the React
  session stayed active, so the next arrow key force-committed a
  session whose editors no longer existed. The identity check now
  cancels it with the v37 sequence (F45); same-id pinned swaps keep
  the session and its drafts.

## 10. Round-8 contracts (live re-verified against 37.0.0)

Round 8 closed the AGY round-8 review (1 major, 4 minor, 2 nit) and
added the row-identity failure contracts. Differential gates
F48–F55 live in `full-row-r8-identity-contract.spec.ts`; the number
editor selection gates F56–F57 live in
`full-row-number-editor.spec.ts`. Every gate runs on both engines
with `expect(og).toEqual(ref)` plus explicit v37 anchors.

- **Arrow routing from an active-row non-editable DIV uses the live
  event-source anchor (F48).** When `Tab`/`Shift+Tab` or an API
  `startEditingCell` lands focus on the non-editable `id` DIV, arrow
  keys now route from that DIV's own row/column coordinates instead
  of a stale focused-cell snapshot: horizontal arrows roam into the
  row's first editor, vertical arrows commit/cross per the §6/§8
  matrix. The previous stale-snapshot path mis-committed the session
  and flew focus to an unrelated cell.
- **Modifier matrix (F49).** From idle, every modified `Enter`/`F2`
  chord opens the editor; inside a session `Enter` commits with
  `Shift`/`Alt` held but is suppressed with `Control`/`Meta`, and
  every `Escape` chord (including `Shift`/`Control`/`Alt`/`Meta`)
  cancels. Printable characters still obey the Ctrl/Meta/Alt guard.
- **Same-id swaps rebind the live node (F50).** A same-`getRowId`
  data swap or reorder keeps the session and drafts, and
  `RowEditSession.rebind(data, rowIndex)` re-anchors it to the live
  object and its current container index: a later commit writes the
  new `rowData` object (never the discarded reference), `oldValue`
  anchors the swapped-in baseline, and every event reports the
  current `rowIndex`.
- **Numeric/string id drift is normalized on both identity ends
  (F51).** Session identity compares `String(rowId)` in both the
  React `isRowEditing`/same-row checks and the model-commit seam, so
  replacing `id: 1` with `id: '1'` keeps the four editors mounted
  with an active session instead of producing a zombie session.
- **Seam-cancel payloads (F52).** Row-model-driven cancellation
  carries the dirty cell's editor draft on
  `cellEditingStopped.value` (baseline on untouched cells), emits
  `newValue` as an own-enumerable `undefined` with
  `valueChanged: false`, and reports `rowIndex: null` for pinned
  containers; drafts never reach the row data.
- **`getRowId` failure contract (F53/F54).** A non-function
  `getRowId` (`null`/number) survives grid render and every
  zero-row/column-only commit; the next commit with a non-empty
  row-model container throws the v37 `TypeError` synchronously —
  `'getRowId is not a function'` for `null`, `'callback is not a
  function'` for other non-functions — and the grid stays mounted.
  A `getRowId` that itself throws propagates its own error verbatim.
- **ColumnDefs-only commits stay silent (F55).** A
  `setGridOption('columnDefs', ...)` rebuilds no row nodes, so under
  an invalid `getRowId` it must not throw on either grid; the
  assertion only fires for the three row-model keys
  (`rowData`/`pinnedTopRowData`/`pinnedBottomRowData`) and only when
  the target container is a non-empty array.
- **No-`getRowId` sessions are positional.** With no `getRowId`
  callback at either endpoint, every own-container row-model commit
  allocates fresh node identity and cancels the session; the
  start-time presence of a callback latches, so adding one
  mid-session does not retroactively keep an already-positional
  session alive.
- **Number editor selection contract (F56/F57).** A `type="number"`
  editor honors `input.select()` even though `setSelectionRange`
  throws on it: dblclick, `Enter`, in-row `Tab` and keyless API
  starts select all, so typing replaces the baseline (`"10"` + `42`
  → `"42"`); `F2` takes the native-focus path and appends at the
  caret end (`"1042"`); arrow retargets (`'keep'`) leave the native
  selection untouched. The replaced numeric draft commits as a
  number and writes through to the model row.
- **Dialect-neutral event bus descent.** The deferred event queue
  moved from the compat package into core as `DeferredEventBus`
  (generic `isDestroyed`/sync-event-set/`onError` injection, zero
  console calls in core), keeping the v37 sync-vs-deferred dispatch
  contract while carrying its byte cost on the core budget. Final
  gzip sizes: compat 9900 / 10000 B, core 41367 / 45000 B.
- **Registered boundaries.** The position-anchored editor restart
  after reorder is documented with probe evidence in §7; it is the
  only residual boundary from the round-8 set — the seam-cancel
  cell-DIV focus landing closed in round 9 (see §11, F63). Neither is
  an event/data divergence.

## 11. Round-9 contracts (live re-verified against 37.0.0)

Round 9 closed the AGY round-9 review (3 minor, 2 nit, 0 blocker/
major). Differential gates F58–F63 live in
`full-row-r9-contracts.spec.ts`; each runs on both engines with
`expect(og).toEqual(ref)` plus explicit v37 anchors.

- **Falsy `getRowId` matrix (F58).** Every falsy non-undefined
  option value (`null`/`''`/`false`/`0`/`NaN`) fails the next
  non-empty row-model commit with `'getRowId is not a function'`,
  while truthy non-functions (`42`/non-empty string/object/array)
  hit the generic `'callback is not a function'` guard; `undefined`
  stays silent. The option setter itself never throws — the reaction
  is deferred until node creation, matching v37's lazy resolution.
- **Self-equal value suppression after a swap (F59).** A same-id
  data swap can land the live node value exactly on the editor draft.
  The commit flush now reads `oldValue` from the live node and skips
  `cellValueChanged` when `Object.is(liveOldValue, draft)`; the
  editor's own stop still reports `valueChanged: true` against its
  baseline, `rowValueChanged` still fires, and the write-through to
  the row object is untouched.
- **Emptied-box seam-cancel fallback (F60, text and number).** An
  editor box emptied over a defined baseline coerces to `null`
  inside the session, but a row-model-driven cancel reports the
  baseline as `cellEditingStopped.value` on v37 (interactive
  `Escape` already did). `cancelFromRowModel` now falls back to the
  baseline whenever the coerced draft is `null`; a box whose
  baseline was itself null stays null, and untouched cells keep
  their baseline.
- **DIV arrow-routing coverage (F61/F62).** F48 only covered an
  API-started id DIV; these gates exercise `navigateFocus` through
  the keyboard-routed DIVs: `Shift+Tab` back onto the active row's
  non-editable `id` DIV and a four-`Tab` crossing that lands on the
  next row's `id` DIV. In both cases four editors stay mounted, and
  `ArrowRight` re-enters the same row's `name` input with zero
  lifecycle events.
- **External-teardown park-back (F63).** Closes the round-8
  seam-cancel focus boundary: after a row-model cancel the roving
  cursor parks on the last editor's cell DIV, and `ArrowDown` roams
  to the next row's same-column DIV instead of dropping focus to
  `document.body`.
- **Residual registered DIFFs.** The round-9 probe battery leaves
  only documented boundaries: `ID8` (duplicate normalized id
  dedup strategy in the client-side row model, not an editing
  defect) and the `B1`/`B2`/`I5`/`N5` position-anchored reorder
  family in §7. Final gzip sizes: compat 9898 / 10000 B, core
  41421 / 45000 B.

## 12. Round-10 contracts (live re-verified against 37.0.0)

Round 10 closed the AGY round-10 review (1 minor, 4 nit, 0 blocker/
major). Differential gates F64–F70 live in
`full-row-r10-contracts.spec.ts`; each runs on both engines with
`expect(og).toEqual(ref)` plus explicit v37 anchors, and the focus
gates poll to a settled steady state rather than sampling remount
transients.

- **External focus ownership on a seam cancel (F64, AGY minor).**
  The raw-engine teardown subscription now parks the roving cursor
  only while document focus actually lives inside a registered
  editor or the active row's non-editable DIV (`focusInside` over
  the shared `focusNodes` registry). A background row-model cancel
  while the user focuses an outside element never steals focus
  back, preserving the F30/F34/F36 no-background-focus-steal
  invariant under the new seam-cancel path.
- **API `stopEditing` park-back (F65, AGY nit L7).**
  `stopEditing(cancel?)` now parks on the current editing cell DIV
  while the grid owns focus, for both the commit and cancel flag,
  before delegating to the session; external focus is again left
  untouched.
- **Pinned-container rematch restores the rematched cell DIV
  (F66, AGY nit L2a/L2b; the review's immediate-sample reading was
  corrected).** Replacing a pinned row by a new id inside its own
  container cancels the session. On 37.0.0 the remount briefly
  leaves focus on `document.body` and a later task restores the
  rematched pinned cell DIV: a settle-aware bilateral probe
  (`/tmp/m7-r10-pinned-api-path.mjs`, t0/t150/t450 samples across
  both `setGridOption` and `updateGridOptions`, both columns)
  shows the steady state is always the pinned cell DIV, never the
  body. The AGY probe sampled the transient and misread it as a
  permanent body drop. F66 polls until the DIV is present, so it
  gates the settled contract. OpenGrid restores synchronously in
  the roving layout effect; only the transient duration differs,
  never the landing target.
- **Row-model shrink clamp (F67, AGY nit L5a).** When the edited
  body row is torn away by a `rowData` shrink, the roving focus
  effect now clamps to the last live body row in the same column
  instead of dropping to the body; pinned and header targets have
  no clamp target and still drop.
- **Non-finite numeric baselines keep their value on an empty stop
  (F68).** The vendor rule was confirmed in the 37.0.0 bundle:
  `SimpleCellEditor.isUntouched()` compares the input's current
  text with its seeded text and, when equal, `getValue()` returns
  the baseline `params.value` verbatim; a non-finite numeric
  baseline (NaN/Infinity) seeds an empty number box, so an empty
  stop carries that baseline. An untouched NaN box therefore emits
  a `cellValueChanged` whose `oldValue`/`newValue`/`newRawValue`/
  `value` are all NaN, a score `cellEditingStopped` NaN triple with
  `valueChanged: true`, and keeps NaN in the live row data; typing
  a value and clearing back to the empty seed is textually
  untouched and behaves identically. A genuinely emptied finite
  baseline still commits null through the default number
  valueParser (`'' -> null`). `coerceRowEditValue` now returns the
  non-finite baseline for empty text instead of null, and the
  `===` change check reports NaN as changed (`NaN !== NaN`) while
  Infinity stays unchanged.
- **Signed zero under `===` (F69, AGY nit #4).** Both equality
  sites — the session snapshot `changed` flag and the controller's
  self-equal `cellValueChanged` guard — use strict `===`, matching
  live 37.0.0 probes (`/tmp/m7-r10-negzero-stop.mjs`): editing
  -0 to 0 (or the reverse) and a same-id swap landing on the
  opposite signed zero emit no value event and stop with
  `valueChanged: false`. The review recommended retaining
  `Object.is` for philosophical robustness; that was overridden
  because the live vendor behavior is `===`, while the NaN path it
  worried about is pinned separately by F68 (NaN always flushes).
- **ValueGetter-only empty seam drafts (F70, AGY nit N1a).**
  `cancelFromRowModel` distinguishes field-less columns: a dirty
  getter-only editor reports its raw draft text (an emptied box is
  `""`) as the stop `value`, never the opened baseline, because no
  field exists for the null fallback to write through.
- **Registered boundaries after round 10.**
  - *Missing-field stale editor cache (r7, AGY nit N1d).* On
    37.0.0 a `city` key absent from the row (baseline undefined),
    typed `X` then Backspace-cleared, still reports the frozen
    first non-empty draft `X` from the dying editor
    (`/tmp/m7-r10-n1d-diag.mjs`, scenarios A–F, including a 300 ms
    settle). OpenGrid reports undefined, consistent with its
    missing-field semantics everywhere else; emulating the vendor's
    stale draft cache would add a one-off state machine with no
    coherent rule, so it stays registered rather than emulated.
  - *Deferred lifecycle timing.* OpenGrid deliberately flushes
    grid lifecycle events in a `setTimeout(0)` macrotask via
    `DeferredEventBus` (listener isolation and pre-destroy drain
    semantics); 37.0.0 dispatches synchronously. A probe that
    resets its event log immediately after a gesture can therefore
    see OpenGrid's start events where the vendor's already drained
    (AGY E3); the payloads are byte-identical and the driver's
    `snapshot()` settle poll normalizes the timing before every
    differential comparison.
  - *Immediate ArrowUp during the pinned remount transient (AGY
    L2b afterUp).* A key pressed while the vendor's restore task is
    still pending lands on `document.body` and is swallowed; once
    settled, both engines roam from the same pinned DIV to the same
    body cell. F66/F67 gate the settled paths; racing the vendor's
    own internal task is not an emulation target.
  - *Generated editor input ids (AGY L4).* The vendor inputs carry
    generated `ag-N-input` ids while clean-room inputs carry no
    vendor id; editor counts, focus target, seeding and every event
    match. Covered by the naming boundary in §7.
  - *Destroy console noise (AGY L8).* 37.0.0 emits seven internal
    errors while tearing down a root with an active session;
    OpenGrid emits zero with the identical six-event lifecycle.
  - *Falsy-`getRowId` recovery crash (AGY G2).* After a batch
    rejected with `'getRowId is not a function'`, restoring a valid
    `getRowId` throws a secondary internal `_destroy` TypeError on
    37.0.0; OpenGrid rolls back cleanly and recovers
    (`recoveryErr: null`). The vendor-internal fragility is not
    emulated.

Final round-10 metrics: gzip core 41586 / 45000 B, compat 9898 /
10000 B; 288 differential gates (F64–F70 added), 851 unit tests,
`verify:m7` 12/12 checks; every source/spec file at or below the
350-line cap.

