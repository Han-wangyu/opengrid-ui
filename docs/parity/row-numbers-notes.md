# Row-numbers column behavioral notes

Registered behavioral boundaries of the M7 `row-numbers-column` port against
the AG Grid 37.0.0 reference (enterprise `RowNumbersService`). Every entry is
either a deliberate, tested divergence or a boundary deferred to a named later
task. Conformance gates live in
`tests/conformance/specs/row-numbers.spec.ts` and
`packages/compat/src/row-numbers/`.

## 1. Consumed nested options

The v37 override refresh copies a whitelist of roughly 26 nested keys
(`!= null` only). OpenGrid currently consumes six; every other key
round-trips silently through the option object's index signature, matching
the upstream habit of ignoring keys the running grid cannot host.

| Nested key | v37 effect | OpenGrid mapping |
| --- | --- | --- |
| `width` | explicit width floor, re-sent values reset ownership | `fitRowNumberWidth` floor |
| `minWidth` | minimum clamp (default 60) | direct |
| `maxWidth` | maximum clamp (default `Number.MAX_SAFE_INTEGER`) | direct; when unset and either the fitted width exceeds the table-wide 960 TanStack default or `resizable` is enabled, the effective maxWidth is `Number.MAX_SAFE_INTEGER` so wide columns are not clamped and resize drags are not capped at 960 |
| `resizable` | unlocks the column-width resize handle | unlocks the core `SizeHandle` |
| `valueGetter` | custom cell value | adapter in `row-numbers.ts` |
| `valueFormatter` | text formatting + largest-text fit preview | adapter in `row-numbers.ts`; a null/undefined formatter result falls back to the unformatted raw value (an explicit empty string is honored); both the fit preview and the per-cell render path are try/catch-guarded because they run inside a React render phase (see §3.9) |

A null/undefined formatter result means "no override", so the raw value is
rendered; getter results and the final rendered value are normalized at the
cell boundary (`null`/`undefined` → `''`, anything else → `String(value)`),
matching v37's `toStringIfPossible` cell rendering.

## 2. Deferred nested-option matrix

| Nested key(s) | v37 effect | Deferred to |
| --- | --- | --- |
| `contextMenuItems` | row-number cell context menu tokens | M7 `context-menu-tokens` |
| `onCellContextMenu` | context-menu event on the column | M7 `context-menu-tokens` |
| `onCellClicked`, `onCellDoubleClicked` | cell interaction events | no dedicated task yet; event-surface triage before M8 planning |
| `suppressCellSelectionIntegration` | range/cell-selection class integration | M7 `range-header-highlight` |
| `headerComponent`, `headerComponentParams`, `headerStyle`, `headerTooltip` | custom header rendering and tooltip | header/tooltip surface; follows the top-level TooltipModule ledger rows |
| the six `tooltip*` members | cell tooltip pipeline | same tooltip surface as above |
| `cellRenderer`, `cellRendererSelector`, `cellRendererParams` | custom cell rendering | cell-renderer surface; unplanned, re-triage at M8 planning |
| `suppressHeaderKeyboardEvent`, `suppressNavigable` | keyboard/navigation suppression | keyboard-navigation hardening; no dedicated task yet |
| `context` | per-column context shadowing the top-level option | the top-level `context` option is already active and is what callback params receive; nested shadowing waits for the event-surface task |
| `enableRowResizer` | `RowNumbersRowResizeFeature`: a bottom-edge row-height drag handle (distinct from the column `resizable` width handle) | row-height drag feature; no task scheduled yet — the option is accepted without effect today |

## 3. Known divergences

### 3.1 Callback params carry `node: null` and omit `column`/`colDef`

v37 invokes the row-number getter/formatter with the real `RowNode`
(non-null even on static pinned rows, carrying `rowIndex` and `rowPinned`),
plus `column` and `colDef`. The compat layer has no node model for the
synthetic column, so params pass `node: null` and omit the column pair. The
fit preview additionally passes `data: undefined`, matching v37's dummy-cell
call. No task is scheduled for the node model in `MILESTONES.yaml`; this
divergence is re-triaged at M8 planning rather than closed here.

### 3.2 Width lifecycle state machine is partial

Probe-confirmed v37 behavior:

- a user pointer drag sets `isUserSized`; the width then sticks across
  row-count changes, including shrinks;
- the imperative column commands treat the row-number column as a normal
  column except for movement (probes 2026-12-17, v37 37.0.0):
  `api.setColumnWidths([{ key: 'ag-Grid-RowNumbersColumn', newWidth }])`
  applies immediately at both the model and DOM level, with the default
  `resizable: false` and with `resizable: true` (measured 60 → 200 px);
  `setColumnsVisible` can hide and restore it, `setColumnsPinned` can
  re-pin it, and `applyColumnState` can change `hide`/`pinned`/`width`;
  only `moveColumns`/`moveColumnByIndex` is rejected — the column keeps
  its leading slot because its ColDef carries `lockPosition: 'left'` and
  `suppressMovable: true`;
- a forced full `rowData` replacement recomputes and may shrink the column
  back to the fitted width, while transactional removes (with `getRowId`)
  keep the only-grows width;
- re-sending `width` below `minWidth` renders the minWidth floor.

OpenGrid handles the minWidth floor and the drag handle, but keeps widths in
a local `Grid` state map that shadows later `setGridOption('rowNumbers', …)`
width re-sends, and recomputes the fitted width on every normalization
without the only-grows/`isUserSized` ownership state. Closing this needs a
column-width ownership state machine (~80–120 gzip bytes). No column-state
task is scheduled in `MILESTONES.yaml`; the work is unplanned and is
re-triaged at M8 planning rather than grown inside the size-bounded compat
package now.

One part of this surface is already closed: when `rowNumbers: false`
removes the synthetic column and a later `rowNumbers: true` recreates it,
the stale drag width used to survive in the local width map and pin the
recreated column to the old user width (v37 resets it to the fitted
width). `pruneSyntheticColumnWidth` (`engine/column-width.ts`, driven by a
`Grid` effect) now deletes the row-number key while the column is absent,
so re-enabling starts from a clean fitted width. Normal data columns keep
their widths across `columnDefs` changes — the prune is scoped to the
synthetic id only.

Residual boundary (AGY round 5, probe-reproduced): the cleanup observes
committed layouts, so two option writes in one synchronous tick
(`api.setGridOption('rowNumbers', false); api.setGridOption('rowNumbers',
true);`) are merged by React 18 automatic batching — the absent frame
never commits, the effect never sees `present === false`, and the old
drag width survives (measured 120 px vs v37's reset 60 px). Writes across
separate ticks reset correctly on both sides. Closing it requires an
epoch/`flushSync` signal across the compat/Core boundary, which conflicts
with the compat gzip ceiling; it is triaged with the width-ownership
state machine at M8 rather than patched in the size-bounded package.
React 17 legacy hosts batch only inside synthetic event handlers, so the
same-tick residue appears there only inside an `onClick`-style callback;
in `Promise`/`setTimeout`/native-event paths React 17 flushes the first
update before the second and the boundary disappears (static analysis;
the react17 isolated host runs type checks and production/development
Vite builds, but no rowNumbers browser spec).

Controlled-width counterpart (AGY round 6, Core direct-consumer path
only — compat never passes `columnWidths`/`onColumnWidthsChange`, so the
compat surface is unaffected): when a Core `<Grid>` consumer owns the
width map, the prune effect can only clean its internal `localWidths`
(still `{}` in controlled mode) and cannot delete the row-number key from
the external map. A drag width persisted outside the grid therefore
shadows the recreated column's fitted width after an off/on toggle. The
fix belongs to the same M8 width-ownership state machine, which must
assign cleanup responsibility (external notification vs read-time
filtering) for the controlled map.

### 3.3 RTL pin is locked left

v37 pins the row-number column on the right under `enableRtl`. The core
renderer is LTR-only; `enableRtl` is ledger-tagged M10 (`rtl-support`) and
the column is hard-pinned left until then.

### 3.4 Grouped-header filler model differs

With an uneven header tree, v37 spans the row-number leaf across the full
header height (`ag-header-span-height`) and renders no filler cell; the core
header window renders a `role="presentation"` placeholder on the shorter
branch. The accessible contract is identical — exactly one
`role="columnheader"` named "Row Number", and no presentation-role cell
carries an `aria-label` (asserted in the conformance spec) — but the DOM
structure and the group cell's `aria-colspan` attribute differ. This is a
general header-window divergence, not specific to row numbers, and stays
until the header model is reworked.

### 3.5 Pinned containers number locally

Both implementations restart numbering at 1 inside each pinned container
(three top and three bottom fixture rows read 1/2/3 per container). Static
pinned rows have no pinned-sibling value-getter branch; the sibling path
exists only for v37's manual pinning row model, which OpenGrid has not
ported. Combined with 3.1, pinned getter calls therefore receive
`node: null` where v37 passes the pinned node.

### 3.6 Quartz ASCII fit boundary for non-ASCII glyphs

`measureRowNumberText` is a constant-advance ASCII model (digits 8.75 px,
brackets 5.75 px, fallback 8 px) calibrated against the v37 Quartz DOM
measurements for digit counts and formatter output such as `[25]`. It
deliberately ships no Unicode width table: a code-point-class table would
cost more gzip budget than the fit preview's purpose justifies, and v37
itself can only measure because it owns a live DOM at grid creation.
Round-2 differential probes (v37 DOM vs `fitRowNumberWidth`, port 8130
fixture) registered the boundary:

| Sample | v37 DOM | OpenGrid fit | Deviation and cause |
| --- | --- | --- | --- |
| `"1️⃣"` (3 code points) | 60 px | 60 px | equal — both hit the 60 minWidth floor |
| `"😀100"` (4 code points / 5 UTF-16 units) | 80 px | 70 px | under-wide −10 px — emoji advance ~18 px, model charges 8 px |
| `"\u200B".repeat(20) + "1"` (zero-width spaces) | 60 px | 204 px | over-wide +144 px — zero-width code points accrue 8 px each |
| `"1\u0301\u0302\u0303\u0304\u0305"` (combining marks) | 60 px | 84 px | over-wide +24 px — combining diacritics occupy no horizontal advance |
| `"1\r\n2"` (CRLF) | 60 px | 69 px | over-wide +9 px — the single-line DOM collapses line breaks |
| `"１２３４５"` (fullwidth digits) | 102 px | 75 px | under-wide −27 px — fullwidth advance ~14 px, model charges 8 px |
| `"9".repeat(1000)` | 8894 px (4.9 ms) | 8785 px (0.028 ms) | −109 px, ~1.2 % cumulative drift; neither side breaks down on long strings |

ASCII numeric numbering — the only v37 default output — stays exact. The
60 px minWidth floor only masks samples whose estimated width lands at or
below 60 px (the `"1️⃣"` case: ~59 px estimate floored to 60 px). The three
over-wide samples escape the floor on the OpenGrid side and render
genuinely too wide (ZWSP 204 px, combining marks 84 px, CRLF 69 px vs the
v37 DOM's 60 px); every deviation in the table appears only when a
`valueFormatter` returns non-ASCII, control characters, or extremely long
strings (the 1000-digit ASCII sample drifts ~1.2 % from cumulative rounding).
A future DOM-measurement pass at runtime would be the fix if a real
consumer needs it.

### 3.7 Find service never searches the row-number column

Probe-verified on the v37 fixture (`artifacts/probes/rownumber-find-interaction.mjs`):
with `findSearchValue: '1'` the reference renders eight `.ag-find-match`
marks across data cells but zero inside `ag-Grid-RowNumbersColumn`, and a
second search (`'item-1'`, three marks) again leaves the column untouched.
The OpenGrid find engine builds its search columns from
`options.columnDefs` only (`find-model.ts`), so the synthetic row-number
column is invisible to match counting and highlighting by construction —
no explicit exclusion or special case is needed.

### 3.8 Spreadsheet-mode focus and selection boundaries (forward constraint)

The compat grid does not enable the core `<Grid spreadsheet>` prop today,
so the row-number cells are not focusable or selectable in any shipped
configuration. Once the M7 `range-header-highlight` and
`clipboard-header-and-callbacks` tasks turn spreadsheet mode on, the core
selection machinery needs an explicit rule for the synthetic column:
`entryCell`, `canFocus`, and drag `pointAt` (`grid.tsx`) currently treat
column 0 as an ordinary data column, which would let range selections and
`Ctrl+C` TSV payloads include row-number text. Probe evidence on v37: the
row-number cell carries `tabindex="-1"` and can take keyboard focus, but
clicking/dragging it is whole-row selection, never a cell-range payload.
The exclusion rule lands in core with those tasks, not in this one.

### 3.9 Throwing getter/formatter is isolated per cell (AGY round 7)

A migrated `valueFormatter: p => '#' + (p.node.rowIndex + 1)` throws on
the documented `node: null` (§3.1), so failure isolation is a live
migration path rather than a theoretical one. Probe evidence on the 8130
fixture (`artifacts/probes/rownumber-throw-isolation.mjs`,
`rownumber-throw-initial2.mjs`):

- **v37 update path** — a throwing option installed via `setGridOption`
  on a healthy grid: the error escapes that synchronous API call (the
  caller can `try/catch` it), zero `pageerror` events fire, the grid
  stays mounted, the row-number cells retain their previous content, and
  a later `setGridOption('rowNumbers', true)` restores default
  numbering. A throwing `valueGetter` behaves identically.
- **v37 initial path** — `createGrid` with a throwing callback itself
  throws and returns no API: the shell renders the header row but no body
  rows ever render, a `pageerror` does fire, and the instance is
  unrecoverable without destroy/recreate.
- **OpenGrid both paths** — the per-cell `value` callback in
  `row-numbers.ts` wraps the getter/formatter chain in `try/catch` and
  falls back to the default `String(index + 1)` numbering, so a failing
  cell renders its row number instead of unmounting the React root.

Two residual divergences follow from the React scheduling model and are
accepted: OpenGrid cannot surface the error to the `setGridOption`
caller (option translation runs in a scheduled render, not on the call
stack), and an initially-throwing config renders a full working grid
with fallback numbers rather than v37's dead header-only shell. Both are
strictly more resilient; the parity contract that matters — the grid
survives, row numbers stay visible, and swapping the option recovers the
column — holds on every probed sequence. The guard is per cell, so a
callback that throws only for one row leaves neighboring formatted cells
untouched (asserted in `row-numbers.test.ts`).
