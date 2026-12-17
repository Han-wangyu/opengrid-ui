# Find service behavioral notes

Registered behavioral boundaries of the M7 find-service port against the
AG Grid 37.0.0 reference (enterprise `FindService`). Every entry here is
either a deliberate, tested divergence or a boundary deferred to a named
later milestone. Conformance gates live in `tests/conformance/specs/find.spec.ts`
and `packages/compat/src/find/`.

## 1. Public-api event delivery is synchronous, not macrotask-queued

The reference routes public-api `findChanged` events through `ApiEventService`,
which queues dispatches and flushes them on the next macrotask (`setTimeout(0)`,
no dedupe). The compat api uses a DOM `EventTarget`, so listeners fire in the
same tick as the engine dispatch.

- Wire payloads (type, ordering, counts after a settle, event object fields)
  are identical; only intra-tick delivery timing differs.
- The compat event object carries `api` and `context` alongside the four find
  fields, matching v37 `EventService` common-field enrichment
  (`GridOptionsService.addCommon` attaches both to every dispatched event); the
  `context` value is read live at dispatch time on both sides.
- The conformance spec measures counts on a quiesced grid after a settle, so
  the gate is timing-agnostic by construction.
- Reentrant option writes from inside a listener therefore nest
  synchronously: when listener L1 triggers a second commit while the first
  event is still being delivered, that commit runs its own complete
  prepare/flush cycle inside the outer emit (the outer flush releases its
  hold before emitting, so the reentrant cycle cannot be stranded), and
  later-registered listeners (L2) and `onFindChanged` observe the nested
  event before the outer one (LIFO order for those channels). The reference
  macrotask queue drains each VM turn FIFO, so every listener finishes
  `alpha` before any `beta` is dispatched. Final settled state and event
  counts converge identically; only the intra-tick ordering differs.
- Registered for closure with the generic event-bus milestone, where a
  macrotask-flushing bus can be shared by every api event, not just find.

## 2. Layout-only option changes do not synthesize a findChanged

In the reference, changing `rowHeight` re-runs the client-side row model,
which emits `modelUpdated`, and `FindService` refreshes from that lifecycle
listener — so an active search observes one extra `findChanged` even though
no find option changed. OpenGrid has no row-model lifecycle bus yet; the
controller reacts only to find options and to row/column/pinned data keys
(`rowData`, `columnDefs`, `pinnedTopRowData`, `pinnedBottomRowData`).

- No synthetic event is emitted to paper over the missing bus: a faked event
  would carry no semantic change and would diverge in payload timing anyway.
- Same-value string option writes are skipped exactly like
  `GridOptionsService.updateGridOptions` (primitives fire only on value
  change; object-typed values, including `null`, are force-fired), verified
  by the `sameValueReplay` / `contextOnly` conformance probes.
- Two further v37 refresh trigger families ride the same lifecycle bus and
  are deferred with it. The option-reaction `refresh` keys
  (`groupSuppressBlankHeader`, `showOpenedGroup`) recompute find while
  preserving the active match; they only exist once row grouping exists, so
  they land with the grouping milestone. The cell-edit reactions
  (`cellValueChanged`, `cellEditingStopped`, `cellEditValuesChanged`,
  `batchEditingStopped`, plus the spanned-cell update) run through a
  macrotask debounce and refresh with the active match preserved; they land
  with the editing milestone, where the debounce timing can be matched
  against the real edit session rather than faked ahead of it.
- Closure tracked with the same generic event-bus milestone as entry 1.

## 3. getGridOption('findSearchValue') answers undefined after a null clear

The reference stores `null` in `gridOptions` and answers `getGridOption` with
`null`. The typed compat facade deletes the key (`exactOptionalPropertyTypes`)
and answers `undefined`. Engine semantics are unaffected: the clear is still
force-fired, deactivates the search, and dispatches exactly one
active-to-inactive `findChanged`; a repeated null clear stays event-silent.

## 4. Non-stringifiable values, plain arrays, and duplicate colIds

### 4.1 Plain-array cells: counts conform, highlight marks do not

The v37 mount gate (the `CellCtrl` renderer override) is
`!compDetails && !isLoading && findSvc.isMatch(rowNode, column)`: it tests
for a configured cell renderer, not for stringifiability. A plain-array cell
with no custom renderer therefore receives `FindCellRenderer` upstream. Both
the counting path (`getMatchesForValue` via `_toString`) and the renderer use
the native `Array.prototype.toString` comma join, so the marks wrap the same
comma-joined text that feeds the match count.

OpenGrid counts arrays through the identical `toString()` path, so
`totalMatches`, `findGetNumMatches` and navigation agree with the reference.
The React renderer deliberately keeps array cells opaque (`isStringifiable`
in `find-cell.tsx` rejects arrays): array values reach the grid as React
children, and replacing that output with mark elements would change how the
cell renders for a non-primitive input. Symbols are the smaller sibling gap:
upstream `_toString(symbol)` succeeds, so symbols both count and highlight;
OpenGrid counts them but never installs marks.

React-element values are not a gap: upstream can only render element-like
content through a custom cell renderer, and a configured renderer blocks the
find renderer at that same gate; OpenGrid reproduces the opaque outcome with
its `isValidElement` guard.

### 4.2 Duplicate colIds: upstream auto-suffixes, OpenGrid shares one id

When a second definition claims an already-used `colId`, v37
`ColumnModel.getServiceColId` keeps the first column on the requested id and
allocates the first free `${colId}_1`, `${colId}_2` suffix to the next one
(logging warning 273). Because `isMatch` / `getNumMatches` key off the unique
`Column` object, the duplicates are independently addressable.

OpenGrid has no uniqueness allocation: `options/columns.ts` and
`find-model.ts` hand every duplicate the same colId string. Counting still
walks every column model, so `totalMatches` includes both columns exactly as
upstream does. The per-cell surface collapses instead: the engine token map
is keyed by colId string (`tokenFor`, first creation wins), so
`findGetNumMatches` / `findGetParts` cannot distinguish the duplicates and
the visual columns share one highlight token. Keyboard navigation shares the
fate: `findInContainer` locates the active cell with a `findIndex` on colId,
so a same-row `next()` onto the second duplicate re-anchors to the first
column every time — the active cell never advances while `numOverall` still
increments. Closing this requires unique-id allocation in the core column
model, which affects column state beyond find; it is registered here and
deferred to the column-model milestone rather than patched locally.

### 4.3 Same-container duplicate row objects: first occurrence wins

v37 mints a distinct `RowNode` for every entry of a row array, so a dataset
that lists the same row object twice (`[row, row]`) produces two independent
nodes: each occurrence counts, `totalMatches` includes both, and navigation
visits each in turn. OpenGrid keys its match maps by row object identity, so
a repeated object inside one container would re-enter its own match array,
double-count matches and let `next()`/`previous()` outrun `totalMatches`.

`countContainerMatches` therefore dedupes per container with a strict
per-refresh identity `Set`: the identity is consumed at its first occurrence
unconditionally — even when that first cell does not match — so a match found
only on a later occurrence contributes nothing, and a repeated object can
never re-enter its own match array. `rebuildRowIndex` is first-wins for the
same reason: the row-index map and the match map must resolve one object to
the same first-occurrence position. Every identity-keyed read surface then
collapses onto that position: `findGetNumMatches`, `findGetParts` and the
`activeMatch` node all report the first occurrence's `rowIndex`, and later
occurrences are invisible to navigation. Separate containers keep independent
sets, so a genuinely shared object across pinned/center rows still counts once
per container as before. The full per-occurrence node model is owned by the
row-node milestone; until then this entry records the bounded behavior and the
differential harness does not probe same-container identity duplicates.

## 5. Upstream goTo boundary bug corrected in OpenGrid

v37 `FindService.goTo` routes an overall match number with
`if (match <= centerNumMatches)` — the center test omits `topNumMatches`.
Whenever pinned-top rows hold matches, center targets are admitted against
the wrong boundary and resolved with a wrong local offset, and matches past
`centerNumMatches` fall through to the bottom container even when they belong
to the center. The upstream bottom branch already computes
`topNumMatches + centerNumMatches` correctly, which reveals the intended
arithmetic.

OpenGrid `find-navigation.ts` gates the center branch on
`match <= top.numMatches + center.numMatches` and offsets center lookups by
`top.numMatches`, so routing stays correct with pinned-top matches present
(pinned by the cross-container `goTo` tests in
`find-engine-navigation.test.ts`). This is a deliberate correction: the
differential harness never compares `goTo` output on a dataset with
pinned-top matches, and any probe added there must assert OpenGrid's routing
rather than replicate the upstream defect.

## 6. Throwing post-commit listeners never rewind a settled commit

In the reference, public-api event listeners run from the macrotask queue
(section 1), long after the synchronous option commit and its internal
`FindService` refresh have completed; a throwing api listener therefore
cannot undo state already committed. OpenGrid notifies synchronously, so the
engine splits the flush into two phases: a pre-commit phase (option writes,
model swap, user-callback counting) that stays fully rollbackable, and a
post-commit phase (version bump, subscriber calls, `findChanged` dispatch and
`onFindChanged`) that can only throw forward.

`FindEngine.prepare` runs the pre-commit phase inside `FindNotifier.run`,
which parks every bump and dispatch while a run frame is active (a single
nesting `hold` counter, shared by run frames and the flush replay, makes
reentrant commits from inside `getFindText` share the outer hold instead of
disarming it; parked work rides a three-level `pending` field: idle, a parked
bump, and a parked bump plus dispatch). `FindController.commitOptions` narrows
its try/catch to that phase and calls `FindNotifier.flush` past the boundary.
The flush drains parked bumps under the hold in one loop — subscriber
reentry during a tick parks into that same loop — then releases the hold
before the single `findChanged` emit, so a reentrant commit made from inside
an event listener gets its own complete flush instead of being stranded.
A subscriber throw aborts the drain and discards everything still parked, so
a failed cycle can never ghost-emit from a later write; a throw from
`onFindChanged` still leaves the option snapshot, the bound model and the
counted matches on the new commit, and a later healthy write reuses the same
channels. Pre-commit failures (malformed containers, throwing `getFindText`)
still roll both layers back atomically, and a `getFindText` or
`findOptions.toJSON` callback that destroys the grid blocks the commit
phase from writing onto the dead engine. The `jsonEquals` option
comparison stringifies user-supplied `findOptions`, so its `toJSON`
and getter hooks run before the destroyed guard and share the same
pre-commit boundary: a throwing hook leaves every committed field on
the last good commit instead of half-installing the next case format.
`jsonEquals` takes the v37 identity branch first: same-reference
`findOptions` never reach `JSON.stringify`, so a cyclic options object is
safe to re-refresh and redundant `toJSON`/getter calls are skipped.
`refresh()` also carries a monotonic `refreshEpoch`: a reentrant commit made
from inside a pre-compute callback (`getFindText`, `toJSON`, getters —
reachable through the unframed `findRefresh` api path) runs its own complete
refresh and advances the epoch, so the outer frame abandons its stale local
containers at the commit guard instead of overwriting the newer committed
state; the newest write always wins. `bindModel` wraps its refresh in the
same rollback contract as `commitInner`: a throwing compute phase restores
the previously bound model through `FindModelState.restore`, so a failed
rebind leaves neither a torn model reference nor half-counted containers,
and a healthy same-reference retry rebinds for real.
The direct `FindEngine.commit` entry is `prepare` plus an immediate `flush`,
so callers that drive the engine without a controller still observe
notifications synchronously.

## Evidence

- Trigger taxonomy and v37 source mapping: `artifacts/m7-prep/find-refresh-triggers.md`.
- Differential probe: `tests/conformance/specs/find.spec.ts`.
- Unit coverage: `packages/compat/src/find/*.test.ts`.
- Boundary ADRs: [0056](../adr/0056-behavioral-contract-parity-boundaries.md),
  [0057](../adr/0057-gridoptions-gridapi-compatibility-facade.md).
