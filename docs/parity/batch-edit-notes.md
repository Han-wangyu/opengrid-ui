# Batch-edit session behavioral notes

Registered behavioral boundaries of the M7 `batch-edit-session` port against
the AG Grid 37.0.0 reference (`BatchEditModule`). Every entry is either a
probe-verified wire contract that the conformance gate pins, a deliberate
divergence, or a boundary deferred to a named later task. Conformance gates
live in `tests/conformance/specs/batch-edit.spec.ts`,
`tests/conformance/specs/batch-edit-edges.spec.ts`,
`tests/conformance/specs/batch-edit-round2.spec.ts`,
`tests/conformance/specs/batch-edit-round3.spec.ts`,
`tests/conformance/specs/batch-edit-round4.spec.ts`,
`tests/conformance/specs/batch-edit-round5.spec.ts`,
`tests/conformance/specs/batch-edit-round6.spec.ts`,
`tests/conformance/specs/batch-edit-round7.spec.ts`,
`tests/conformance/specs/batch-edit-round8.spec.ts`,
`tests/conformance/specs/batch-edit-round9.spec.ts` and
`tests/conformance/specs/batch-edit-round10.spec.ts` (69 differential tests);
engine and dialect unit tests live in
`packages/core/src/engine/batch-edit.test.ts`,
`packages/core/src/engine/batch-controller.test.ts`,
`packages/core/src/engine/batch-controller-display.test.ts`,
`packages/core/src/engine/batch-controller-missing-field.test.ts` and
`packages/compat/src/batch/`.

## 1. Layering

The port follows the ADR 0058 split: generic session machinery lives in
core, the compat package only speaks the v37 dialect.

- `packages/core/src/engine/batch-edit.ts` — the framework-free
  `BatchEditSession` (stage/repeat/cancel/commit, composite row/column keys,
  baseline anchoring, ordered change list).
- `packages/core/src/engine/batch-controller.ts` — the lifecycle presenter:
  session state, event token dispatch, option-callback fan-out and
  destroy-time teardown.
- `packages/core/src/react/batch-editing.tsx`, `grid-batch.ts`,
  `batch-config.ts` — editor mounting, off-screen target parking and the
  generic editable/value config.
- `packages/compat/src/batch/batch-controller.ts` — a 35-line dialect shim
  configuring the core presenter with the v37 event tokens
  (`batchEditingStarted/Stopped`, `cellEditingStarted/Stopped`,
  `cellValueChanged`) and the `onBatchEditingStarted/Stopped` option keys.
- `packages/compat/src/batch/batch-options.ts` — the v37 editable-callback
  params shape and fieldless `valueGetter` baseline resolution.

## 2. Pinned wire contracts

The following were verified against the live v37 UMD fixture on the local
conformance server and are asserted by the differential specs.

### 2.1 Session lifecycle is engagement-gated

`startBatchEdit()` alone emits nothing; a second `startBatchEdit()` while a
session is active is a no-op. The `batchEditingStarted` event fires at the
first editor open, immediately before `cellEditingStarted`, and only once
per session. A commit or cancel with zero editor engagement emits no
`batchEditingStopped` at all. Engagement latches even when the first editor
is dismissed with Escape: the later cancel then emits
`batchEditingStopped` with an empty `changes` list.

### 2.2 `startEditingCell` speaks the v37 wire dialect

The wire param is `{ rowIndex, colKey, rowPinned? }` — `colKey`, not
`colId` — and pinned rows are addressed by container-local indices with a
`rowPinned: 'top' | 'bottom'` discriminator. The compat GridApi facade
accepts the same shape and translates it to the internal column id; no
caller adaptation is required.

Probe-verified input validation (fixture `probe13b`) matches the reference
exactly:

- numeric strings coerce (`{ rowIndex: '0' }` opens row 0) while empty
  strings, non-numeric strings, `NaN`, negatives and non-integers are
  silent no-ops — no editor, no `cellEditingStarted`, no throw;
- a `colKey` may be a string, a Column bean exposing `getColId()` /
  `getId()`, or a structural `{ colId }` record; anything else is refused;
- `rowPinned` is a strict whitelist: only exact `'top'` / `'bottom'` route
  to a pinned container, every other value (`'middle'`, `''`, `null`)
  falls back to a body edit rather than failing the call;
- an out-of-range body index (e.g. `9999`) parks until the row exists or
  the session ends, and the parked target is discarded on commit/cancel so
  no editor resurrects after teardown.

### 2.3 Stop-event value keys are unconditional

Every `cellEditingStopped` event carries the own-enumerable keys
`valueChanged`, `newValue` and `oldValue` on both implementations. The
exact payload follows four probe-verified stop flavors
(fixtures `probe12` / `probe12b` / `probe12c`):

- **save** (Enter or `stopEditing(false)`): `newValue` holds the coerced
  typed value, `valueChanged` is `!Object.is(typed, baseline)` — an
  unchanged save still carries `newValue` with `valueChanged: false`;
- **cancel** (Escape or `stopEditing(true)`): `newValue` stays
  own-enumerable but undefined, `value` reports the editor text — reverting to
  the opened value when the box was emptied — and `valueChanged: false`;
- **retarget** (a second `startEditingCell` replaces a dirty editor in the
  same tick): the dirty text is never staged. For a non-empty box it appears in
  both `value` and `newValue`; for an emptied box `value` reverts to the opened
  value while `newValue` is own-enumerable undefined. Either way
  `valueChanged: false`, then the new editor's started event fires. The
  empty-box rule is shared with cancel and documented in §2.10 (probe20);
- **session-end** (`commitBatchEdit` / `cancelBatchEdit` tears down an open
  editor): `newValue` stays own-enumerable but is set to `undefined` — the key
  is present on the payload, its value is not (probe12b `ownKeys`) — while
  `oldValue` anchors the session baseline and `valueChanged: false`. The
  `value` scalar at this flavor is a rendering-timing artifact rather than a
  wire contract and is covered separately in §2.7. Dirty un-Entered text is
  discarded entirely on cancel.

Re-editing the same cell never re-baselines: `oldValue` stays the value the
session started from, and only the last staged value reaches the commit.

### 2.4 Commit emits exactly one value event per unique cell

Repeated stages of one cell collapse to a single `cellValueChanged` at
commit, and the `changes` list is ordered by first stage. No
`rowValueChanged` event is emitted. Text entered into a numeric column is
coerced to the numeric type before commit (`'333'` commits as `333`).
Pinned-row value events carry `rowPinned` and the container-local
`rowIndex`, and `source: 'edit'`.

### 2.5 Fieldless getter columns stage but never mutate

A `valueGetter`-only column can be staged and appears in `changes` (with the
displayed getter result recorded as `oldValue`), but commit cannot write a
field, so the underlying row object is never mutated. The next session
re-baselines `oldValue` from the last committed value for ordinary field
columns.

### 2.6 Numeric coercion boundaries collapse to the same cancel fallback

The shared `coerceCell` runs before staging. Clearing a numeric cell to the
empty string coerces to `null`, which is a genuine change (probe `J1/J2`:
the stop reports `newValue: null`, reopening shows an empty input) and is
preserved through the pending layer rather than swallowed by nullish
coalescing. Inputs that fail coercion (e.g. `'abc'` or an out-of-range
numeric literal on a numeric column) throw and the editor close degrades to
a cancel: nothing is staged, the session stays alive and the cell keeps its
baseline. Boolean columns accept case-insensitive `'true'` / `'false'`
text. These boundaries are framework-level coercion behavior shared with
the non-batch editor path, not batch-specific wire differences.

### 2.7 Session-end `value` is a rendering-timing artifact, not a wire contract

Of the four stop flavors in §2.3, three (save / cancel / retarget) carry a
deterministic `value` scalar because the edit model is still live when the
event is built. The **session-end** flavor is different: the editor is being
torn down in the same tick as the dispatch, so `value` reflects whatever the
edit model happens to still hold, not a semantic rule.

In the v37 UMD, `dispatchCellEvent` sets `value = cellCtrl.value`; that getter
runs `refreshCell → updateAndFormatValue → getValueForDisplay(from:"edit") →
getValue → getPendingEditValue` (bundle lines 62494 / 52107 / 61911), which
returns the live editor value unless it is the `UNEDITED` sentinel, then the
pending value, then `undefined` (falling back to source data). Because
`refreshCell` is sequenced just before dispatch and the model is torn down at
different points for numeric versus string editors, the residual `value`
depends on teardown ordering. The six-scenario `probe15` matrix shows there is
no unified rule — only the *other* keys are stable:

| Scenario | Column | `oldValue` (baseline) | Reopen state | Ref session-end `value` | OG `value` (= baseline) |
| --- | --- | --- | --- | --- | --- |
| A | numeric | `null` | clean | `333` (staged) | `null` |
| B | numeric | `null` | dirty `444` | `333` (staged; dirty ignored) | `null` |
| C | numeric | `40` | clean | `77` (staged) | `40` |
| D | numeric | `40` | dirty `88` | `40` (source; model gone) | `40` |
| E | string | `"Eve"` | clean | `"Eve"` | `"Eve"` |
| F | string | `"Eve"` | dirty `"Eve2"` | `"Eve"` (dirty ignored) | `"Eve"` |

Across all six the wire contract is identical: `newValue` is own-enumerable
but `undefined`, `valueChanged: false`, and `oldValue` equals the session
baseline (the key set is the `ownKeys` list printed by the probe). Only the
display `value` moves, and it moves differently per column type.

OpenGrid anchors the session-end `value` to the baseline. That is the only
deterministic, type-independent rule; it matches the string path (E/F) and the
already-torn-down numeric path (D). Reproducing the numeric staged-value
residuals (A/B/C) would require cloning the upstream edit-model teardown
scheduler — framework internals, not a documented contract. The round-2
conformance spec therefore projects out only `value` for the single strict
cross-side session-end diff while still asserting `oldValue` / `newValue` /
`valueChanged` / own-keys / `rowPinned` / `columnId` / event types
byte-for-byte; the deterministic save-flavor `value` stays strictly asserted in
the other specs.

### 2.8 A missing field has an own-undefined baseline, distinct from explicit null

A row that does not define the edited field reads back `undefined` at runtime,
which is a different cell value from an explicit `null`. The batch layer keeps
that distinction intact end to end (fixture `probe16`, differential spec
`batch-edit-round3.spec.ts`, fixture rows `r7` missing `city` and `r8` with
`city: null`):

- the engine change record's `oldValue` is an own-enumerable key carrying
  `undefined` (the object shorthand always creates the key), whereas the
  explicit-null row carries `null`; `Object.is(undefined, null)` is `false`, so
  SameValue staging never collapses the two;
- a concrete edit over an undefined baseline stages normally. Clearing the
  editor still coerces empty text to `null` (§2.6), which remains a distinct
  pending value rather than restoring the undefined baseline or removing the
  stage — a missing field cannot be "un-added" by clearing within one session;
- `cellEditingStopped` (both the save stop and the session-end stop) and the
  commit-time `cellValueChanged` keep `oldValue` own-enumerable with the
  `undefined` value through save, reopen, external cancel and commit;
- on commit the field is *added* to the row object (assignment onto an absent
  key); on cancel the absent key is never created, while an explicit-null field
  keeps its null and its key.

Type model. Only the "old" side is widened to `CellValue | undefined`
(`oldValue`, the stop baseline, the config `value()` read): a staged `newValue`
is always concrete because `coerceCell` never produces `undefined`. The React
editor holds its baseline in a holder object
(`{ value: CellValue | undefined } | undefined`) so a genuinely captured
`undefined` is distinguishable from a baseline that was never captured, and a
save whose typed value is `undefined` (a missing-field cell with no editor
input) stages or commits nothing. The session-end `typed` slot is likewise
allowed to be `undefined`, which that payload flavor ignores while anchoring at
the baseline.

### 2.9 An empty Enter over a never-defined field is a non-edit, not a null edit

The §2.8 own-undefined baseline needs a companion rule for the *empty* gesture.
Verified on the live v37 fixture by `probe17` and pinned by
`batch-edit-round4.spec.ts` (fixture row `r7` missing `city`):

- opening a missing-field cell and pressing Enter with no typing — inside a
  batch or as a standalone inline edit — or externally committing while such an
  editor is still untouched, is a **non-edit**: the stop reports
  `valueChanged: false`, nothing is staged, the commit `changes` list is empty
  and the row never gains the field key. OpenGrid previously fabricated an
  `undefined → null` edit because empty text coerced to `null` against an
  `undefined` previous value;
- the React bridge (`resolveSaveValue` in `batch-editing.tsx`) encodes this as
  `text === '' && open.value === undefined → undefined`, after which the
  stage / immediate-commit gate skips the value entirely. An explicit-null cell
  is unaffected: its opened value is `null`, not `undefined`, so clearing it
  still flows through coercion and yields a genuine `null`;
- coercion's `previous` argument anchors at the session **baseline** held in
  the `baselineRef` holder, not at the possibly-staged value the editor opened
  with. Thus stage `'hello'` → reopen → clear to `''` → Enter resolves to
  `null` (the undefined baseline makes empty/non-string coerce to `null`),
  matching the reference, instead of the empty string that a staged-string
  previous used to produce. First edits and post-commit edits have
  `baseline === opened value`, so only the staged-reopen path changes;
- the shared `coerceCell` (TSV import/export semantics, §2.6) is unchanged; the
  missing-field non-edit rule lives only in the React editor bridge. A mixed
  commit of a missing-field edit and an explicit-null edit (`probe17` case F)
  keeps both baselines distinct in one `changes` list.

### 2.10 An emptied cancel/retarget box reverts `value` to the opened value (probe20)

The §2.9 non-edit rule covers SAVE. The cancel and retarget flavors have their
own empty-box rule, established against the live fixture by `probe20`
(P1–P12) and `probe19` (B1–B4) and pinned by `batch-edit-round5.spec.ts`. When
the editor box is emptied (`text === ''`) on an Escape, `stopEditing(true)` or
a navigation retarget, the stopped event's display `value` reverts to the
**opened value**, across every column type — it does not run empty-text
coercion:

| Opened value | Empty-box `value` | Empty-box `newValue` |
| --- | --- | --- |
| missing field (`undefined`) | own-enumerable `undefined` | own-enumerable `undefined` |
| numeric `10` | `10` (not `null`) | cancel: `undefined`; retarget: `undefined` |
| staged string `'hello'` | `'hello'` (not `''`) | own-enumerable `undefined` |
| explicit `null` | `null` | own-enumerable `undefined` |

For a non-empty box the editor text is coerced along the save path (a throw
falls back to the raw string) and `value` equals that coerced text. The
coercion anchors the session **baseline**, not the possibly-staged opened
value (probe21 Q1a): a numeric cell first cleared to `null` and staged, then
reopened (`open.value === null`, baseline still `10`) and given `'55'`, reports
the number `55` on Escape/retarget — coercing against the opened `null` would
degrade it to the string `'55'`. The empty-box branch still reverts to the
opened value even in that exact scenario (Q1c: empty Escape reports `null`, not
the baseline `10`), so only the non-empty coercion moves to the baseline. The
two payload channels genuinely differ on an empty numeric retarget: `value: 10`
with an own-enumerable `newValue: undefined` (probe20 P12).

A same-tick `key` seed reaches the discard path before the `<input>` mounts
(probe21 Q3a–Q3c): `startEditingCell({ ..., key: 'X' })` followed immediately by
`stopEditing(true)` or a second `startEditingCell` treats `'X'` as the editor
text, so a cancel reports `value: 'X'` (own-undefined `newValue`) and a
retarget reports `value`/`newValue` both `'X'`. With no input and no seed the
fallback is the opened value, as before.

The React bridge (`resolveDiscard` in `batch-editing.tsx`) returns both
channels: `value` is the opened value on an empty box / baseline-anchored
coerced text otherwise, while `typed` (the `newValue` candidate) is `undefined`
on an empty box and is always discarded for cancel. It is threaded to the
controller as a dedicated `displayValue` argument, separate from `typed`. The
controller's non-save branch assigns `value = displayValue !== undefined ?
displayValue : typed` — a presence check, not nullish coalescing, so an
explicit `null` display value survives — and keeps `newValue = retarget ?
typed : undefined`. Save and session-end flavors omit the channel and are
unchanged. This rule is purely about the cancel/retarget payload: it never
stages or mutates data. It also does not flip `valueChanged`, which stays
`false` for these flavors; the one residual gap — a re-edit retarget reporting
`valueChanged: true` upstream (probe21 Q1b, same family as probe18 R5/R9) —
remains deferred under §3.6.

### 2.11 Same-tick cross-cell navigation reads only the host owned by the active target (probe23/23b)

React attaches a ref callback at commit, so when a mounted editor on cell A is
filled and a second cell B is opened in the same tick, the A host (still holding
A's dirty `<input>`) is not yet unmounted when the bridge's `editingRef` already
points at B. Reading a bare `hostRef.current.querySelector('input')` in that
window returns A's stale input, which both overrode B's `key` seed and — on a
same-tick `stopEditing(false)` or `commitBatchEdit()` — staged A's discarded
text into B's row, mutating B's data (probe23 S1–S6; v37 keeps `changes: []` and
both rows untouched).

The host is therefore bound to the target that owns it: a callback ref records
the open target in `hostTargetRef` alongside the DOM node, and `liveInput(target)`
returns the `<input>` only while that recorded identity is still `target`. The
identity is cleared synchronously wherever the open editor is torn down
(`closeEditor`, the before-end hook, the session-subscriber fallback), so the
lingering previous host is never read for the new target. The discard text
resolves in one chain:

```
liveInput(target)?.value ?? target.initialText ?? String(target.value ?? '')
```

The trailing rendered-initial-text fallback also closes the clean, no-seed,
not-yet-mounted retarget gap (probe23b C1/C2): a populated cell reports its
opened value as `newValue` (string `'Ada'`; numeric `10` coerced back to the
number type), while a missing-field or explicit-`null` cell resolves to an empty
box and keeps an own-undefined `newValue` (C3/C4). SAVE paths keep their explicit
seed/opened-value handling and never feed the stringified empty fallback into the
save coercion. The React event-driven save/cancel callbacks are unaffected: they
receive the editor text directly from the mounted `CellEditor` rather than
through the host. Pinned by `batch-edit-round7.spec.ts` (S3/S4/S6/C1/C2).

### 2.12 Same-cell reopen remounts on an open epoch, a re-open is a no-op, and an empty key is no seed (probe24/24b/32/33)

Three same-cell gaps survive the §2.11 identity guard because that guard only
decides *which* mounted input to read; it does not control whether React reuses
the host itself.

**Host epoch (R1/R1b/R3).** The editor host `key` originally encoded only the
cell coordinates. When the same cell was cancelled and re-opened in one tick
(or navigated A→B→A), React batched the close and reopen and, on the identical
key, reused the host and its uncontrolled `CellEditor` — preserving the stale
DOM `.value` and the editor's internal `ended` latch — so a value discarded by
the cancel was re-read and committed (`DIRTY_A` over `Ada`). A monotonic
`epochRef` now increments on every genuine opening and is appended to the host
key, forcing a fresh remount (new `defaultValue`, reset latch) on each reopen.
It lives in a ref rather than state, so a session-version `setTick` re-render
while an editor is open keeps an unchanged key and never remounts an
in-progress draft.

**Same-cell no-op (R2/R4).** Re-calling `startEditingCell` on the cell already
being edited is a silent v37 no-op: no stop/open events fire and the live
editor, DOM and draft are untouched. After the target is built, an equality
check on `rowIndex + columnId + rowPinned` (reusing `isEditing`) returns before
editability re-validation, the epoch bump and the retarget block, so neither a
remount nor an extra stop occurs. v37 returns `undefined` from
`startEditingCell` on every path (probe33), so the core's internal boolean
remains swallowed by the compat bridge; probe33 also pins the event count — one
stop across open + two same-cell recalls + one real retarget, matching v37.

**Empty-string key is no seed (probe32; probe23 B8).** v37 treats an explicit
`key: ''` exactly like an absent key on every path — the box opens on the
cell's current value, cancel/retarget/save all behave as no-seed — so
`grid-batch` only builds `initialText` from a truthy key. Seeding on `''`
previously committed `""` over a string opened value and `null` over a numeric
one (K5/K9) and left retarget `newValue` own-undefined (K4/K7, the case logged
as probe23 B8). Pinned by `batch-edit-round8.spec.ts` (R1/R1b/R2/R3/R4,
K4/K5/K7/K9).

### 2.13 The text editor selects-on-open, appends after a seed, swallows bare End, and collapses bare Home (probe36-45)

Independent re-verification of the round-9 adversarial probes found two cases
the reviewer had marked passing actually failed (P1a/P1c): after re-opening a
cell and typing, v37 replaced the whole value while OpenGrid appended it. The
cause is a pre-existing `CellEditor` gap (the component was untouched by the
round-8 epoch work), not a regression.

**Select-on-open.** v37's `agTextCellEditor` focuses its input and selects the
entire value in `afterGuiAttached`, so the first keystroke *replaces* rather
than appends. Probe36 pins this on a normal first open and probe37 on every
open: `selectionStart=0, selectionEnd=length`. OpenGrid previously only focused
(caret parked at end). The module-level `focusEditor` ref has a stable identity
and React therefore invokes it once per mount; combined with the §2.12 epoch
remount that is exactly once per open, so adding `input.select()` there selects
on every open — including a cancel-then-reopen — without re-selecting on a
plain re-render of an in-progress draft.

**Navigation keys.** With the value selected, probe37/39 map the in-session
keyboard contract: `End` is a cell-navigation key the grid swallows, so the
caret never moves and a subsequent keystroke still replaces; `Home` collapses
the caret to the start; the arrow keys reach the input and natively collapse
the selection to one end. Bare `Home`/`End` cannot be left to the browser:
probe45c injects a listener-free vanilla `<input>` into the same scrollable
ancestor (`[data-og-scroll]`) and bare `Home` still does not move its caret,
because macOS Chromium routes the bare `Home`/`End` default to scrolling that
container rather than to the editable text. The earlier probe40-44 "React
delegation" reading was wrong — probe44 moving the node out of the React root
also moved it out of the scroll container, which is what restored the native
action. `End` is therefore canceled explicitly and `Home` sets the caret to
start explicitly with `setSelectionRange`, matching v37's observed positions
deterministically; the arrows keep their native behavior and IME composition
still returns early before either branch runs.

**Seeded open appends instead of selecting.** A char-seeded open —
`startEditingCell({ key })` in batch edit, or typing the first character on a
focused spreadsheet cell — must not select-all. v37 parks the caret just past
the seed so the next keystroke appends (probe45 T2a/T2c, probe45b F3): `key:'Y'`
opens with `selectionStart=selectionEnd=1` and typing `Z` commits `YZ`, whereas
the round-9 unconditional `select()` overwrote the seed and committed `Z`. The
editor takes a `selectOnOpen` prop and chooses between two stable module-level
ref callbacks — `focusAndSelect` for a seedless open and `focusAtEnd`
(`setSelectionRange(len, len)`) for a seeded one. The batch and spreadsheet
call sites pass `selectOnOpen={initialText === undefined}`, so an empty-string
`key` (which the batch layer normalizes to no seed) still selects the whole
existing value (probe45b F4), matching v37.

**Modified Home/End stay native.** The explicit bare-key handling is guarded
to keys without modifiers, so `Shift+Home`/`Shift+End` (and the Ctrl/Meta/Alt
variants) keep their native text-selection behavior. probe45c shows the
unintercepted native actions already match v37 inside the scroll container
(`Shift+Home` from caret 2 selects `0..2`; `Shift+End` from 0 selects `0..4`),
and probe45 T4c plus probe45b F1/F2 pin the resulting commits (`X`, `Xcd`).
Without the guard the round-9 branch collapsed the selection and committed
`Xabcd`.

**Known non-emulated quirk.** v37 only swallows `Home` *after* a full
`cancelBatchEdit()` → `startBatchEdit()` session restart (probe38 case C); on
the first open and across every retarget and save within one continuous
session — the real multi-cell flow — `Home` always collapses to start
(probe39). OpenGrid collapses `Home` uniformly, which matches the continuous
session and native input semantics and diverges only in caret placement
(never a committed value) on the obscure restart path, so the restart quirk is
not emulated. Pinned by `batch-edit-round9.spec.ts` (S1-S6): select-on-open,
type-replaces, End-then-type, Home-to-start, native arrows, and remount select;
and `batch-edit-round10.spec.ts` (R1-R6): seeded caret-at-end with append, the
empty-key select-all fallback, numeric seed join, and Shift+Home/Shift+End
selection extension. A browser test in `tests/browser/spreadsheet.spec.ts`
additionally pins that typing directly on a focused spreadsheet cell keeps the
opening character instead of overwriting it.

## 3. Deliberate divergences

### 3.1 Row data stays pristine until commit (v37 write-through quirk not emulated)

Probe evidence on the v37 fixture shows the reference mutates the live row
node's field while the batch is still open, and the timing is internally
inconsistent: the `data` snapshot attached to `cellEditingStarted` /
`cellEditingStopped` params sometimes shows the staged pending value and
sometimes the session baseline, depending on whether the cell is staged for
the first or a repeated time and on which later task the params object is
constructed. `cellValueChanged` params, by contrast, always carry the
post-mutation row on both sides.

OpenGrid deliberately keeps the row data pristine until commit. The staged
value lives in the session, the cell renders the pending value through the
editor/marker layer, and cancel therefore has nothing to roll back. The
explicit `oldValue` / `newValue` / `valueChanged` keys — which are stable
on the reference — carry the actual value contract; the edited field inside
lifecycle-param `data` snapshots is a construction detail. The differential
normalizer (`tests/conformance/shared/dataset.mjs`, used by both fixture
apps) accordingly omits the edited column from `cellEditingStarted` and
`cellEditingStopped` data snapshots while still comparing every sibling
field, and the specs assert pristine row data and no value events directly.

A named consequence: a sibling `valueGetter` column that derives from the
edited field (the fixture's `upper` getter over `name`) keeps rendering the
baseline-derived value while the batch is open, where the reference's
write-through may already show the pending-derived value. This is the same
pristine-until-commit boundary, not an independent divergence; the staged
cell itself and the post-commit values match.

### 3.2 Only the owner-prefixed batch marker is a cross-product DOM contract

A staged cell is marked with an owner-prefixed `*-cell-batch-edit` class
(`og-cell-batch-edit` in OpenGrid) plus a `data-og-batch-edit` attribute;
the reference marks `.ag-cell-batch-edit`. The spec compares the
batch-edit token set rather than the full class array because purely
structural renderer tokens (`cell-editing`, `cell-normal-height`,
`cell-value`, inline-editing state classes) are renderer-internal. No
row-level batch token exists on either side: batch state is a cell contract,
not a row contract. The Quartz highlight colors are matched literally
(background `rgba(220, 181, 139, 0.16)`, text `rgb(66, 47, 0)`).

### 3.3 Pinned-row DOM uses OpenGrid container semantics

The reference renders pinned rows as `.ag-row.ag-row-pinned` with
string row indices `t-0` / `b-0` inside dedicated pinned containers;
OpenGrid renders `.og-row-pinned[data-og-pinned-row]` with
`.og-cell[data-og-col-id]` and a namespaced
`data-og-pinned-row-index` carrying the container-local index. The
body-only `data-og-row-index` attribute is deliberately never emitted on
pinned rows: body selectors (including the find and keyboard suites) rely
on that attribute naming exactly one row per index, and the pinned
containers restart their indices at zero. The semantic payload
(container-local index, `rowPinned` discriminator, staged marker,
identical event sequences and change records) is parity-identical; the
selector difference is isolated in the test driver's per-side config.

### 3.4 Renderer scheduling requires harness settle waits

The reference dispatches editor and session lifecycle events on a later
task than the DOM unmount that closes the editor. The driver polls until
the captured event list is length-stable across two windows
(`settle()` in `batch-driver.ts`) rather than reading immediately, and
`cancelBatchEdit` waits for marker removal to flush so the React
renderer's commit timing cannot race the marker-count assertion. These are
harness accommodations for scheduling, not product behavior differences:
given settle time, the captured event sequences are byte-identical after
normalization.

### 3.5 One event object serves both dispatch lines

`batchEditingStopped` (and every other lifecycle event) is constructed once
and the same props object — including the same `changes` array reference —
is passed to both the `EventTarget` listeners and the grid-option callback.
This mirrors ordinary event-bus semantics, where an event is a single
mutable record and listeners are expected not to mutate it. No defensive
copy is made: cloning per dispatch would diverge from reference identity
checks and add allocation to the commit hot path for a misuse case.

### 3.6 Missing-field retarget staging and re-edit `valueChanged` are deferred (probe18/19)

The §2.3 retarget flavor is byte-for-byte parity for **populated** cells. The
round-5 correction of `probe18` (five un-awaited `.fill()` calls had raced
into the retargeted editor, manufacturing false matches and a fictional
"same-column text carry") establishes, with proper awaits and `<undef>`
markers, that a first-open populated editor replaced by another
`startEditingCell` discards its dirty text: the source stop carries the typed
text in `value`/`newValue` with `valueChanged: false`, the commit `changes`
list is empty, the source row keeps its original value and the target keeps
its own value. No text moves between cells in any direction — `probe18`
R1/R2/R3/R6/R8 and `probe19` A1/A2/A4 all match, including cross-row and
cross-column navigation and both commit and cancel. The round-5 empty-box
payload rule (§2.10) is separately parity.

Two narrow seams remain, both confined to **missing-field** cells and to the
`valueChanged` flag of an already-staged (re-edit) cell. Neither changes row
data for the populated path, and AGY round-5 agreed to defer both:

1. **missing-field dirty retarget auto-stages in the reference but is
   discarded by OpenGrid.** On a cell whose field is absent, a first-open
   dirty editor torn down by navigation is treated by the reference as a save:
   the stop reports `valueChanged: true`, a `cellValueChanged` fires and the
   value is staged and committed (`probe18` R7 / `probe19` A3: `r7.city`
   becomes `'hello'` with a new field key; the same-column target `r8` stays
   `null` on both sides — there is no carry). OpenGrid reports
   `valueChanged: false`, stages nothing and adds no key. On a staged-then-
   reopened missing-field cell the reference additionally re-stages to the
   latest draft while OpenGrid keeps the first stage (R4/R11: commit `'draft'`
   vs `'hello'`). The reference's own staging split is internally inconsistent
   — a populated re-edit keeps its first stage (R9) where a missing-field one
   re-stages — so there is no single cloneable data-model rule;
2. **re-edit retarget `valueChanged` flag.** When an already-staged cell is
   reopened and then retargeted, the reference builds the teardown stop with
   save semantics, so `valueChanged` is typed-vs-**baseline** and reads `true`
   even when the staged text is left unchanged (`probe18` R5/R9; `probe21` Q1b
   is the numeric instance — after the round-6 coercion fix its `value`/
   `newValue` match as a number `55`, leaving only this flag). OpenGrid
   reports the retarget flavor with `valueChanged: false`. Here the staging
   outcome and final row data already match; only the event flag differs
   (`probe17` case E is the same gap on a cancel).

Flipping the controller's retarget flag to close seam 2 would regress the
first-edit navigation cases that already match and break the same-tick
programmatic retarget contract pinned in `batch-controller.test.ts`, so it is
not changed piecemeal. Re-triage when the edit-navigation / full-row editor
surface is scheduled. `probe18-retarget-staging.mjs` (corrected),
`probe19-round5-adversarial.mjs`, `probe20-cancel-retarget-value.mjs` and
`probe21-round6-adversarial.mjs` are the evidence fixtures;
`batch-edit-round5.spec.ts` and `batch-edit-round6.spec.ts` assert the parity
subset, and no differential spec asserts the two deferred seams (A3/P9 and the
R4/R5/R9/R11 flag/staging splits, including Q1b's flag).

## 4. Deferred boundaries

| Surface | Boundary | Deferred to |
| --- | --- | --- |
| Missing-field / re-edit retarget | v37 auto-stages a dirty retarget on a fieldless cell and flags re-edit retarget stops `valueChanged:true`; OpenGrid discards and flags false. Populated retarget and the empty-box payload are parity (§3.6) | edit-navigation / full-row editor surface; re-triage at M8 planning |
| Full-row editing | The v37 full-row editor flow (`fullRow: true`) is not part of this task; only cell-level batch editing is wired | M7 `full-row-editing` |
| Undo/redo of staged edits | `undoCellEditing` / `redoCellEditing` and the undo stack remain ledger-pending | undo/redo surface; re-triage at M8 planning |
| Rich select / custom editors inside a batch | Only the text/number editor path is exercised inside a session | M7 `rich-select-editor` |
| Numeric editor native input control | v37's number editor open/cancel DOM for a non-numeric seed (e.g. `key:" "`, probe25 P5c) follows the native number-input control rather than the text editor; not yet reproduced. Text-cell select/caret parity is covered by §2.13 | M7 `rich-select-editor` / number-editor surface |
| Char-seeded open with a non-printable or multi-char `key` | Only a single printable BMP character is a valid seed (§2.13). v37 otherwise ignores/remaps the `key` argument instead of writing it literally (probe46 A8, probe46c D1): `Backspace`/`Delete` open the cell cleared to `""`; `F2` opens the existing value with the caret parked at the end (no selection); `Enter`, a multi-char string (`"AB"`) and a multi-code-unit emoji (`"😀"`) open the existing value selected-all. OpenGrid currently seeds any truthy `key` verbatim, so `"AB"`/`"F2"`/`"Backspace"` are written as literal text. A full fix needs a third editor focus mode (existing value, caret-at-end, no selection) the two-mode `CellEditor` does not yet model, so it is not patched piecemeal here | editing-keyboard surface; re-triage at M8 planning |
| Editor blur on outside click | v37 defaults `stopEditingWhenCellsLoseFocus:false`, so clicking outside the grid leaves the editor open and fires no `cellEditingStopped` (probe46 C1, probe46c D3: editor still present, `stops:0`). OpenGrid's `CellEditor` `onBlur` always commits and closes (`stops:1`). This is an option-default difference, not a teardown race; matching it means honoring the option rather than changing the unconditional blur commit that the spreadsheet and existing blur-commit tests rely on | editing-focus surface; re-triage when keyboard-navigation parity is scheduled |
| Editor validation contracts | `validateEdit` / `getEditValidationErrors` remain pending on the editing ledger rows | editing-validation surface; no task scheduled yet |
| Framework carriers in event params | v37 `node` / `column` / `colDef` beans normalize to scalar facts; OpenGrid params pass `node: null` and the dialect colDef object | node-model surface; unplanned, re-triage at M8 planning |
| Focus restore after editor close | Closing the batch editor does not move DOM focus back to the originating cell; the wire event contract is unaffected | editing-focus surface; re-triage when keyboard-navigation parity is scheduled |
| Option memoization across batch bumps | Each `batchVersion` bump re-runs the compat `normalizeOptions` column construction; functionally correct, allocates on every stage | compat perf pass; track with the next size/perf milestone rather than this behavior task |
