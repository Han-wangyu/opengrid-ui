# Column menu and column chooser — behavioral parity notes

Clean-room parity notes for the M7 `column-menu-and-chooser` task,
targeting AG Grid 37.0.0 with `columnMenu: 'new'` (the v37 default).
Every contract below was observed live against the official
unmodified UMD builds on the conformance server with probes
`/tmp/m7-column-menu-observe*.mjs`; vendor bundle citations name
behavioral facts only and no vendor code is translated into the
product. The next task (`context-menu-tokens`) owns the right-click
callback surfaces; this task covers the header column menu, the
column chooser, the popup infrastructure they share, and the column
state APIs the built-in tokens invoke.

## 1. Scope and ledger cluster

Activated from `mapped-pending` (all milestone M7):

- GridOptions: `columnMenu`, `suppressMenuHide`, `popupParent`,
  `getMainMenuItems`, `getColumnMenuItems`, `postProcessPopup`,
  `onColumnMenuVisibleChanged`, `suppressScrollWhenPopupsAreOpen`.
- GridApi: `showColumnMenu`, `hidePopupMenu`, `showColumnChooser`,
  `hideColumnChooser`, plus the token backing methods
  `moveColumns` / `moveColumnByIndex`, `autoSizeColumns` /
  `autoSizeAllColumns`, `setColumnsVisible`, `setColumnPinned`,
  `applyColumnState` / `resetColumnState` / `getColumnState`,
  `getColumn` / `getColumns` and sort accessors as far as the tokens
  require.
- ColDef: `menuTabs` (legacy only, see boundary),
  `columnChooserParams`, `suppressHeaderMenuButton`,
  `mainMenuItems`, `columnMenuItems`; ColGroupDef: `mainMenuItems`,
  `columnMenuItems`.
- Deferred to their own surfaces: `sideBar` / Columns Tool Panel
  rows (`toolPanelClass`, `suppressColumnsToolPanel`,
  `suppressFiltersToolPanel`, `allowDragFromColumnsToolPanel`) and
  the drop-zone menu (`getColumnDropZoneMenuItems`), which need the
  side-bar host; chart/export/clipboard tokens stay excluded until
  their modules exist.

## 2. Header menu button contract

- Every leaf column header renders a menu button (`span` with the
  menu-button styling, never a native `button`), always visible by
  default because `suppressMenuHide` defaults to `true`. Setting
  `suppressMenuHide: false` keeps the element in the DOM with zero
  opacity and reveals it on header hover.
- `suppressHeaderMenuButton: true` removes the button from that
  header; the menu remains reachable through `showColumnMenu(colId)`
  and through the header right-click path.
- Column group headers carry no menu button in the new menu;
  `showColumnMenu` with a group key is a silent no-op (no visible
  event). Provided groups receive generated ids (observed `"0"`),
  never the header name, so name-based lookups return `null`.

## 3. New column menu contents and tokens

Default token list for an unsorted, unpinned, movable leaf column,
observed from the `getColumnMenuItems` callback
(`source: 'columnMenu'`):

```
sortAscending, sortDescending, separator,
pinSubMenu, separator,
autoSizeThis, autoSizeAll, separator,
moveLeft, moveRight, separator,
columnChooser, resetColumns
```

Rendered labels in order: Sort Ascending, Sort Descending, Pin
Column, Autosize This Column, Autosize All Columns, Move Left, Move
Right, Choose Columns, Reset Columns. Separators render as
presentational divider elements with no ARIA role.

State-conditional token resolution:

- Sort tokens reflect the column's sort state. Unsorted shows
  `sortAscending` + `sortDescending`. With ascending sort active the
  list shows `sortDescending` + `sortUnSort` (label "Clear Sort");
  descending mirrors with `sortAscending` + `sortUnSort`. Activating
  a sort token closes the menu and applies the sort; Clear Sort
  clears it.
- `pinSubMenu` opens a second popup layer whose items are
  `menuitemradio` mutually-exclusive checks: No Pin
  (`aria-checked=true` when unpinned), Pin Left, Pin Right. The
  parent item exposes `aria-expanded` false/true. Selecting a pin
  closes the whole menu.
- `moveLeft` is disabled (`aria-disabled=true`) on the first column;
  the symmetric last-column rule applies to `moveRight`. Observed
  API quirk: in the 37.0.0 UMD the programmatic move APIs
  (`moveColumnByIndex`, `moveColumns`) mutate `getColumnState()`
  order while leaving `getColumns()` order and the `columnMoved`
  event untouched in some configurations; the menu tokens share the
  same engine path. Differential gates pin observable order through
  column state and header rendering rather than asserting the
  vendor's internal desynchronization.
- `autoSizeThis` resizes the one column to its content width
  (observed 200 -> 114 px on the fixture); `autoSizeAll` resizes all.
- `resetColumns` restores the definition order, visibility and
  sizing baseline.
- `columnChooser` opens the chooser dialog described in §5.

## 4. Open/close, focus and events

- Open routes: header button click, `showColumnMenu(colKey)` with an
  `auto` position, and header right-click (the new menu reuses the
  column menu; a `columnHeaderContextMenu` event fires alongside the
  visible event). An unknown colKey or a group key is a silent
  no-op with no event.
- Each open dispatches `columnMenuVisibleChanged` with
  `{ visible: true, switchingTab: false, key: 'columnMenu' }`.
  `switchingTab` exists only for the legacy tabbed menu.
- Opening a second menu while one is open replaces it: only the new
  column's header carries the open marker, and the event stream is
  two `visible: true` entries with no intervening `visible: false`.
- Close routes: item activation (except submenu parents and
  `suppressCloseOnSelect` items), `hidePopupMenu()`, outside click,
  and Escape. Close dispatches `visible: false`.
- Focus on open lands on a menu option; the exact first-active item
  follows the mouse position when opened by click (the option under
  the cursor activates), otherwise the first option. ArrowDown walks
  options, Enter activates and closes, Escape closes and restores
  focus to the header cell DIV (`role="columnheader"`), not the
  button span.
- `postProcessPopup(params)` fires on every open with exactly these ten
  keys: `api`, `column`, `context`, `ePopup`, `eventSource`, `mouseEvent`,
  `rowNode`, `tooltipLocation`, `tooltipPosition`, `type`. Programmatic
  `showColumnMenu('name')` passes the header menu button as `eventSource`
  and `mouseEvent: null`. Direct `showColumnChooser()` passes
  `column: null`, the current focus or `document.body` as `eventSource`
  (see §111), and an own `mouseEvent` property whose value is `undefined`.
  During the menu-to-chooser handoff both callbacks receive the launching
  column; button/API opens retain the original menu button, while a
  contextmenu-opened menu hands its chooser the header label.
- `popupParent` (an HTMLElement) reroutes the popup tree into that
  element instead of the document body, including for the chooser.

## 5. Column chooser

`showColumnChooser(params?)` and `hideColumnChooser()` open a
centered 300x300 dialog (`role="dialog"`, aria-label "Choose
Columns"), regardless of whether it was launched standalone or from
the menu's Choose Columns token; a `column` anchor param changes
neither position nor highlighted row in 37.0.0. Visibility events use
`key: 'columnChooser'`.

Structure:

- Header row: an Expand/Collapse-All-Groups toggle (icon button,
  aria-label "Expand All Column Groups"), a select-all checkbox
  (aria-label "Toggle All Columns Visibility") with a tri-state
  wrapper (all visible -> checked; mixed -> indeterminate; none ->
  unchecked), and a search text input (placeholder "Search...",
  aria-label "Search columns").
- A virtualized tree (`role="treeitem"` rows, `aria-level`,
  `aria-checked`, `aria-expanded` on groups): leaf columns at indent
  levels, provided groups as expandable rows with open/closed icons,
  a per-row visibility checkbox ("Press SPACE to toggle visibility
  (visible/hidden)"), a drag handle and the label.
- Toggling a leaf checkbox flips that column's visibility immediately
  and updates the grid; the dialog stays open. Toggling a group row
  applies to its leaves. The select-all widget hides or shows every
  column and reflects mixed state as indeterminate.
- Search filters the tree by label; a group with a matching
  descendant is retained (search "sco" keeps the Metrics group row),
  and a zero-match run shows a "No matches" empty state and zero
  rows.
- Clicking a group label (or its expand icon) collapses/expands its
  children without touching visibility.

`ColumnChooserParams` (grid API argument and ColDef
`columnChooserParams`, the ColDef value applies when launched from
that column's menu):

- `suppressColumnFilter` removes the search input.
- `suppressColumnSelectAll` removes the tri-state checkbox.
- `suppressColumnExpandAll` removes the header expand widget;
  per-row group expand icons remain.
- `contractColumnSelection: true` starts groups collapsed.
- `suppressSyncLayoutWithGrid` freezes the chooser layout against
  grid reordering; `columnLayout` supplies a custom tree.

## 6. Custom item resolution

- Precedence (from the vendor resolver declaration): ColDef/ColGroupDef
  `columnMenuItems` -> grid `getColumnMenuItems` -> legacy
  `mainMenuItems` / `getMainMenuItems` -> the default token list.
- A per-column `columnMenuItems` array fully replaces the menu:
  observed `['pinLeft', { name: 'Only Name' }]` rendered exactly
  Pin Left and the custom item with no auto separators.
- Custom `MenuItemDef` supports `name`, `disabled`, `checked` with
  `menuItemRole` (`menuitemradio` observed as aria-checked radio),
  `subMenu` (nested token/def mix, its own popup layer),
  `suppressCloseOnSelect`, `icon`, `cssClasses`, `tooltip`,
  `shortcut`, `ariaLabel`. Every custom action, including nested `subMenu`
  entries, receives exactly `api`, `column`, `columnGroup`, `context`,
  `node`, and `value`; `node` is present with value `null` on header menus.
  Nested definitions are parameterized without mutating the user objects.
- Unknown string tokens are silently dropped. An explicit `items: []`
  does not open a menu and emits no visible event. A non-empty array made
  only of unknown tokens and/or separators does open an empty menu and
  emits the normal visible:true/false pair. Adjacent/duplicate separator
  handling follows the observed builder; gates pin the rendered divider
  count rather than the input array.
- `getColumnMenuItems` also fires for the Columns Tool Panel and
  chooser right-click surfaces with `source:
  'columnsToolPanel' | 'columnChooser'` and tool-panel default tokens
  (`scrollIntoView`, `rowGroup`, `value`, `pivot`, `moveUp`,
  `moveDown`); those surfaces are deferred with the side bar, but the
  `source` field is part of the callback contract now.

## 7. Boundaries and non-goals

- **Legacy tabbed menu** (`columnMenu: 'legacy'`): a different
  tabbed container (general/filter tabs, event key
  `generalMenuTab`, tab switch events with `switchingTab: true`).
  The option is accepted; the new menu surface is rendered and the
  divergence is registered here rather than emulating a second
  menu framework. `menuTabs` is legacy-only and stays mapped-pending
  with this note.
- **Side bar / Columns Tool Panel / Filters Tool Panel**: hosted
  panel registry, apply mode and sections need the side-bar
  container (M7 has no side-bar task); ledger rows stay pending with
  a cross-reference.
- **Drop-zone pill menus** and pivot/row-group/aggregation tokens
  require row grouping (M8).
- **Chart, export, clipboard, notes, calculated/duplicate-column
  tokens** resolve only when their modules exist; unknown tokens are
  dropped anyway, so no code is needed now.
- **Vendor license console banner**: the enterprise UMD prints a
  trial watermark message; it is vendor noise, never replicated
  (exclusion guard already covers license/watermark strings).
- **Generated DOM ids and stylesheet internals**: clean-room popups
  carry no vendor-generated ids or vendor class names; gates assert
  roles, labels, ordering, disabled/checked state, events and
  observable grid state, not vendor class strings.

## 8. Implemented architecture

- Core exposes the `@opengrid-ui/core/column-menu` subpath. Menu resolution,
  sorting, state application, chooser filtering and visibility state live
  under `packages/core/src/column-menu/` and `packages/core/src/engine/`;
  the React popup host, menu, submenu and chooser render through the same
  controller and store. `openSequence` replaces a menu without an
  intermediate close, while request identity prevents stale layout
  callbacks from publishing visible state after a handoff.
- Compat exposes `@opengrid-ui/compat/column-menu` and
  `@opengrid-ui/compat/react-host`. It wires the API methods, option
  normalization, post-process parameters and event translation. Chooser
  visibility changes use one batched `columnVisible` event per user
  gesture rather than one event per leaf.
- Naming: all product symbols use the `og-`/OpenGrid vocabulary;
  vendor bean names and trademarks appear nowhere in product code.

## 9. Gate plan

Differential Playwright gates on a shared fixture (reference page
`column-menu.html` plus the OpenGrid route), covering: button
visibility including `suppressHeaderMenuButton`/`suppressMenuHide`;
default token order and labels; state-conditional sort and pin radio
submenu; disabled edge move items; open/replace/close event
sequences and keys; Escape focus restore; outside click and
`hidePopupMenu`; chooser tree structure, search, select-all
tri-state, group collapse and per-column params; custom item
precedence, unknown-token dropping and submenu rendering;
`popupParent` routing and `postProcessPopup` invocation;
`showColumnMenu` no-op contracts. Vendor-only console noise and
legacy/side-bar boundaries are asserted as registered exclusions.

## 10. Second-round live facts (probes observe10–observe20)

Capability suppression matrix (observed `defaultItems` and rendered
menus on 37.0.0):

- `sortable: false` drops the sort pair together with its trailing
  separator.
- `suppressMovable: true` and active `lockPosition: true | 'left' | 'right'`
  values drop the whole move group (pair + separator); the items are not
  rendered disabled. Explicit `false` and `null` remain movable and override
  an inherited `defaultColDef.lockPosition: true`.
  Edge columns keep both items rendered, with `moveLeft` /
  `moveRight` carrying `aria-disabled` at the first / last slot.
- `suppressAutoSize: true` drops only `autoSizeThis`; `autoSizeAll`
  stays. `resizable: false` and `enablePinning: false` change nothing
  in the new menu (pin submenu still rendered and functional).
- `lockPosition: true` does not block pinning through the menu radio
  in 37.0.0; the pin action lands on column state.
- Separator normalization: unknown string tokens disappear, then
  leading/trailing and consecutive separators collapse. An explicit
  `getColumnMenuItems: () => []` does not open a popup and emits no
  open/close pair. A non-empty list containing only unknown tokens or
  separators opens a zero-option menu and still emits the pair.
- Standalone custom pin tokens render as `menuitemradio` with
  `aria-checked`; separator divs carry no ARIA role.

Keyboard and focus (API-opened menu):

- Focus lands on the first enabled-or-disabled menu option (a `div`
  with `role="menuitem"`). Arrow keys walk only option roles
  (separators skipped), disabled options still receive focus, and
  navigation wraps at both ends.
- Enter/Space activates; `ArrowRight` on the pin parent opens its
  submenu layer and focuses the first radio (`No Pin`); `ArrowLeft`
  closes the submenu. Hovering the parent also opens it.
- Escape closes and restores focus to the header cell
  (`role="columnheader"`), never the menu-button span. Scrolling the
  grid does not close an open menu.

Chooser details:

- The dialog is a centered 300x300 `role="dialog"` titled
  "Choose Columns"; Escape closes it, an outside click does not.
- Suppressed widgets (`suppressColumnFilter` /
  `suppressColumnSelectAll` / `suppressColumnExpandAll`) stay in the
  DOM but are hidden; all three together hide the whole header row.
  In 37.0.0 the chooser reads these from `columnChooserParams` only —
  the `showColumnChooser(params)` api argument or the launching
  column's `colDef.columnChooserParams` (api argument wins). Top-level
  grid-option flags of the same name feed the legacy columns tool
  panel, not the chooser, and are not read at chooser open time.
  Hidden wrappers carry `aria-hidden="true"` + `display:none`;
  visible wrappers carry explicit `aria-hidden="false"`.
- With no column groups in the def tree the expand/collapse widget is
  hidden automatically; this auto-hide does not by itself hide the
  header row (only the three explicit suppress flags together do).
- `contractColumnSelection: true` starts groups collapsed.
- Search filters on real key input and is debounced internally; at
  rest a matched leaf inside an expanded group keeps its ancestor groups
  expanded. A collapsed group is never force-expanded by search, even when
  the match is a descendant: only the group row remains. A self-matched
  expanded group keeps its whole subtree; zero matches leaves zero
  treeitems and reveals "No matches". The "No matches" node is always
  mounted — `display:none` while matches exist, `display:block` at zero.
- Group expansion toggles through the open/close icon (and the row
  leading area); the group label itself is a no-op. The leaf label
  row is a visibility toggle.
- Group checkbox uses native tri-state semantics: checked (all
  visible) hides every leaf; unchecked or indeterminate reveals every
  leaf. The global select-all widget follows the same rule. Hidden
  leaves expose `aria-checked="false"`; the indeterminate visual is a
  wrapper class while the input carries no `aria-checked`.
- Tree rows are `role="treeitem"` with 1-based `aria-level`,
  `aria-expanded` on groups, and per-row checkbox aria-labels
  "Press SPACE to toggle visibility (visible|hidden)".
- The expand-all widget is a `role="button"` whose aria-label flips
  between "Collapse All Column Groups" (default expanded state) and
  "Expand All Column Groups".

## 11. Third-round settled facts (probes observe26–observe34)

- Chooser search is debounced on the reference side: sampling within
  ~250ms of real keyboard input can observe a stale row set, so probes
  must wait for a settled state. At rest both grids produce identical
  trees ("sco" -> Metrics group + Score leaf; "zzzz" -> zero treeitems)
  and identical "No matches" visibility (`none` while rows exist,
  `block` at zero). OpenGrid filters synchronously, which is
  observationally equivalent at rest; no artificial debounce is added.
- Playwright `fill()` does not drive the reference search box (no key
  events); only real `keyboard.type()` filters it.
- Suppression markup settled via construction-time throwaway grids:
  grouped grid + all three `columnChooserParams` flags -> header row
  `display:none`, zero height, three wrappers `aria-hidden="true"` /
  `display:none`, identical on both sides. Flat grid, no flags ->
  expand wrapper hidden automatically, select-all and search visible
  with `aria-hidden="false"`, identical on both sides (header height
  differs by theme pixels only, 48 vs 43).
- Runtime `setGridOption('suppressColumn…', true)` is ignored by the
  reference chooser as well; these are not runtime-settable chooser
  inputs, so OpenGrid ignoring them matches.
- Benign documented delta: when one column menu replaces another
  without a close gesture in between, the reference transiently keeps
  two menu nodes in the DOM during the handover while OpenGrid keeps
  one; the `columnMenuVisibleChanged` event sequences and the settled
  DOM are identical, so no behavior change is made.

## 12. Fourth-round settled facts (probes observe39–observe40)

- The chooser dialog is a border-box 300x300 on the reference (1px
  border included; global `[class^=ag-]` rule forces
  `box-sizing:border-box`). OpenGrid now sets `box-sizing:border-box`
  explicitly on `.og-chooser-dialog` so the outer rect matches.
- Default tree labels humanize the field name: fields `id`, `name`,
  `city`, `score`, `rank` render as `Id Column`, `Name Column`,
  `City Column`, `Score Column`, `Rank Column` (first letter upper
  cased); explicit `headerName: 'Metrics'` keeps `Metrics Column
  Group`. Both sides emit identical labels and 1-based levels.
- Per-widget suppression through `showColumnChooser(params)` works for
  each flag individually, not only all-three together. The reference
  hides ancestor wrappers (`_setDisplayed` adds `.ag-hidden`,
  `display:none!important`) while the labeled control keeps its own
  computed display; the comparable signal is therefore effective
  visibility (`offsetParent === null`) plus an `aria-hidden="true"`
  chain, which is identical on both sides for every flag.
- Flat trees (no column groups): the expand control stays mounted with
  the `Collapse All Column Groups` label (zero-group expansion defaults
  to expanded) but is effectively hidden and `aria-hidden="true"` on
  both sides; no `Expand All Column Groups` node exists in that state.
- Outside-click rule with an explicit `popupParent`: pointerdown inside
  the grid GUI or inside the popup-parent (but outside the menu) closes
  the menu; pointerdown outside both surfaces leaves it open. Fixture
  gates derive click points from measured rects rather than fixed
  coordinates.
- `showColumnMenu('does-not-exist')` and `hidePopupMenu()` on a fresh
  grid are silent no-ops on the reference: no throw, `undefined`
  return, zero events, zero menu nodes.

## 13. Review-round hardening facts

- Direct chooser positioning uses the actual grid surface, not the
  zero-size compat wrapper: `rect.left/top + clientLeft/clientTop +
  max(0, (clientWidth/clientHeight - 300)/2)`. The compat root uses
  `display: contents`, while the OpenGrid surface is `.og-grid`.
- A direct chooser close, including programmatic `hideColumnChooser()`,
  restores the element focused before that open when unmount leaves focus on
  `body`. An outside-pointer close does not steal focus back. A
  menu-to-chooser handoff, repeated chooser open, outside pointerdown or
  menu replacement retains the original restore target instead of
  capturing a transient popup node. Escape from a submenu restores focus
  to its parent item; the next Escape closes the root and restores the
  header. Replacing a menu focuses the first item of the new menu.
- Reopening the chooser clears the previous search and recomputes the
  initial expansion state. `contractColumnSelection` therefore applies
  afresh instead of retaining the prior local expansion set.
- Searching for a collapsed group's own label keeps only that collapsed
  group row. A matching descendant retains the ancestor and reveals the
  matching subtree only when expansion rules require it; it does not
  force a self-matched collapsed group open.
- A `colId`-only column without `field` or `headerName` has empty header
  text in v37 and the chooser label is `" Column"`; OpenGrid must not fall
  back to the colId for these display labels.
- `applyColumnState` sorts are applied with explicit `sortIndex` as
  priority, not input-array position. One request batches all sort changes
  into at most one `sortChanged` event; a no-op clear emits none. Raw index
  values are preserved, including negatives, fractions, duplicates, `NaN`,
  and both infinities. JSON serialization misleadingly renders the latter
  non-finite values as `null`; probes must inspect `Number.isNaN` /
  `Number.isFinite` before serialization. When an active update omits
  `sortIndex`, an existing column keeps its previous raw index. A newly
  sorted column gets `null` when it is the only active sort; when companions
  exist, a missing or explicit `null` index is allocated after the current
  maximum (`5 -> 6`, `0.5 -> 1.5`). When an explicit companion arrives in a
  later request, an existing lone `null` column is also normalized after all
  explicit indexes: `city: null` plus `score: 5` leaves `score: 5` and assigns
  `city: 6`. Implicit `undefined` companions retain their raw shape unless a
  new automatic allocation requires the legacy sequence normalization.
  `-5` and both infinities start the next allocation at `0`. `NaN` affects
  automatic columns after it in current column-model order; an automatic
  column before the first `NaN` still receives a finite next index. Multiple
  new columns in one request are allocated in column-model order, not
  request-array order. An entry with
  `sortIndex` but no `sort` updates only an already active column and emits
  one `sortChanged` when the model changes; it does not activate an unsorted
  column. Header interactions discard raw indexes and read back as a fresh
  `0..n-1` priority sequence.
  `getColumnState()` array order is not by itself a stable sort-priority
  claim, and OpenGrid has not yet connected this model to local row
  reordering.
- `setColumnsVisible` and `applyColumnState` deduplicate repeated ids and
  include only columns whose hidden state actually flips. A no-op request
  emits nothing and does not bump state; a one-column change sets `column`
  to that column and a multi-column change sets it to `null`. In one state
  request, show and hide entries are merged by direction and emitted as
  separate batches when both directions occur. Repeated writes to one colId
  resolve to the last requested target state before emission, so contradictory
  hide/show entries do not flash or emit an intermediate visibility.
  `setColumnsPinned` applies the same dedupe, actual-change filtering and
  one-event-per-batch rule; its v37 payload uses `pinned`, `column` and
  `columns` (the latter contains only changed columns, and `column` is null
  for a multi-column batch). Chooser leaf, group and select-all gestures
  likewise emit exactly one `columnVisible` event per direction change.
- Menu open ordering is `postProcessPopup` followed by visible:true. Chooser
  mounting uses the corrected ordering in §53.
  A right-click normally emits visible:true for the opened/replacement menu
  and then `columnHeaderContextMenu`; when a menu is replaced, the old
  visible:false sits between the two visible:true events. Right-button
  pointerup does not independently reopen the menu after `contextmenu`.
  Menu-to-chooser handoff emits menu post/true; chooser true and menu
  visible:false are queued before chooser post-processing, in that order. The reference's unusual synchronous
  `postProcessPopup` re-entry calls can create multiple surfaces or close
  the just-opened popup; OpenGrid's current request-identity guards do not
  reproduce every such pathological re-entrant sequence. Ordinary API,
  click and handoff sequences are aligned; this remains a registered
  exceptional-path delta rather than a claim of full re-entry parity.
  Direct chooser-to-menu replacement also differs structurally: v37 can
  keep both surfaces mounted, while OpenGrid uses one popup slot and emits
  a chooser close for that replacement.
- `Tab` inside either the root menu or a submenu is prevented and leaves the
  surface and focused option unchanged. A custom item with an explicitly
  empty `subMenu: []` still exposes `aria-haspopup="menu"` and
  `aria-expanded`; `ArrowRight` mounts an empty second menu and sets the
  parent's expanded state to true while real focus remains on the parent
  item. No literal `0` is rendered for the empty array. Activating the parent
  item with the pointer/Enter still runs its action and closes the menu.
- Programmatic `showColumnMenu` currently mounts OpenGrid's popup
  synchronously enough to be visible when the API call returns, whereas
  the sampled v37 call had not yet mounted its menu at that exact instant.
  Settled DOM and event order are the parity gates for normal opens.

## 14. Round 5–6 follow-up observations

- Reactive `columnDefs` synchronization uses the same preservation rules for
  omitted sort fields, but its automatic-index arithmetic is separate from
  `applyColumnState`: only finite indexes advance the next value. `NaN` is
  position-aware in both paths and affects only automatic columns at or after
  its column-model rank. Updating an existing active
  column's direction without supplying `sortIndex` preserves its index;
  index-only entries do not activate inactive columns; `sort: null` clears.
  A newly active definition or an active definition explicitly set to `null`
  enters automatic allocation. With `score: null` and an explicit `rank: 5`,
  v37 leaves `rank: 5` and assigns `score: 6`; with a simultaneous automatic
  `name`, column-model order gives `name: 6`, `score: 7`, `rank: 5`.
  After the initial definition sync, an actual reactive sort-model change
  emits one `sortChanged` for that sync and bumps state once; a no-op sync
  emits nothing.
- A mixed-direction pin batch emits `columnPinned` with `pinned: null`;
  same-direction batches retain that direction. Unchanged columns are
  omitted from `columns`, and repeated ids reduce to their final target.
- Chooser search does not trim input: an all-space query has no matches.
  Select-all and group visibility toggles operate on the leaves selected by
  the active search, and unmatched hidden/visible columns outside that set
  retain their prior state. The verified `sco` case gives the Metrics group
  its searched-leaf tri-state and hides only `id`, `score`, and `rank` when
  that checked group is switched off. When a group's own label or any ancestor
  label matches, the entire displayed subtree enters the checkbox tri-state and
  toggle scope. For example, searching `alpha` makes Delta and Gamma act on all
  their leaves even when their own labels do not match. A group with no leaves
  in scope is not reported as checked merely because the empty set compares
  equal to a zero visible count.
- Hovering a disabled parent while a non-empty child submenu is open closes
  the child and restores focus to the root parent item, so Escape still
  closes the whole menu instead of leaving focus on `body`. This does not
  change the special keyboard `ArrowRight` behavior for disabled parents.

## 15. Round-7 edge observations

- Repeated colIds in one `applyColumnState` request are reduced in request
  order. An index-only update before a later activation retains its staged
  index. Old `null` companions and newly automatic columns use the same
  position-aware `NaN` allocation rule described below.
- Automatic sort allocation uses the current column order after
  `applyOrder` has been written. The bag-level `columnOrder` field is ignored
  by v37 and must not reorder columns. With an explicit inactive
  `city: 3` remembered, clearing the other sorts and applying
  `rank/city/score` with `applyOrder: true` gives `city: 3`, then `rank: 4`
  and `score: 5` in moved column order; without reordering, `score: 4` and
  `rank: 5` follow `city`.
- An explicit `sortIndex` on an inactive column survives across API calls
  and is reused if that column is later activated. Supplying `sort: null`
  together with `sortIndex` likewise remembers the index even though the core
  neutral snapshot may omit it; compat `getColumnState()` always exposes
  `sort` and `sortIndex`, using `null` when absent. Clearing an active sort
  with `sort: null` and no index forgets the previous index, so later
  activation allocates a fresh companion index.
- Removing and later readding a sorted column through reactive definitions
  updates the sort model and bumps state without emitting `sortChanged` for
  membership alone. A retained existing column whose direction or index
  changes in the same synchronization still emits once.
- Switching between pointer-opened non-empty submenus remounts the child
  roving state by parent item. Pointer hover opens the child without moving
  focus from its parent, and an unactivated child's options have
  `tabIndex="-1"`. Moving the pointer into a child option focuses it;
  `ArrowRight` on the parent also enters the current child roving option,
  including when that child was already pointer-opened. Pointer activation
  of a parent with only a subMenu keeps it open on repeated clicks rather
  than toggling it closed.

## 16. Round-8 state and focus follow-up

- Inactive explicit sort indexes are shared by `applyColumnState`, reactive
  column definitions, menu/header sorting and later activation. An index-only
  write to an inactive column is remembered even though the core snapshot may
  omit it. Compat public state always includes `hide`, `sort` and `sortIndex`
  with `false`/`null` materialization, so a saved state also clears fields
  that were absent from the neutral snapshot. Clearing an active sort with
  `sort: null` and an explicit `sortIndex` replaces the remembered value;
  omitting the index on that clear forgets it. When a memory write changes
  while the active sort model is unchanged, the API/definition
  synchronization still emits one `sortChanged`; writing the same value is a
  no-op. Menu/header activation and subsequent clearing remove the stale
  memory, so later automatic allocation starts from the current companions.
- `defaultState` supplies per-column defaults for every leaf known to that
  request, including columns absent from `state`. For a repeated colId, **every
  state entry** is merged over `defaultState` in request order; fields omitted
  by a later duplicate therefore inherit the default and can overwrite the
  earlier duplicate. Unknown colIds are ignored as default targets, but make
  `applyColumnState` return `false`; known entries and defaults still apply.
  `pinned` accepts boolean shorthand: `true -> "left"` and `false -> null`.
  `applyOrder` remains driven by the original state entries and is not expanded
  to every column enumerated through `defaultState`.
- Duplicate colIds in `applyOrder` / `moveColumns` reduce to one position while
  preserving the requested first-occurrence order; moving the same id more
  than once cannot duplicate entries in the column-state order.
- `NaN` allocation is based on column-model position, not on whether the value
  was introduced by the current definition commit, repeated unchanged, written
  through a duplicate, or attached to an old `null` companion. The first `NaN`
  rank switches subsequent automatic columns to `NaN`; columns before it keep
  finite indexes. Repeating a definition therefore has the same positional
  result as a new write. A fresh inactive `sortIndex: null` /
  `sort: null, sortIndex: null` is normalized to no memory and emits nothing;
  a newly added definition column with an inactive index can remember that
  index but does not by itself emit `sortChanged`. Menu, ordinary header and
  Shift-header sorting clear all other inactive index memories.
- After pointer movement from a child option back to its expanded root parent,
  real DOM focus returns to the root item even if the root roving index did not
  change. Radio and checkbox items participate in `ArrowRight` entry into a
  submenu. Settled v37 menu options, including the highlighted option, expose
  `tabIndex="-1"`; OpenGrid matches that rather than using a roving `0`.
- Ordinary header keyboard navigation remains a separate gap from menu focus
  restoration. With one header row, v37 Tab/ArrowRight move to the next leaf,
  Shift+Tab/ArrowLeft to the previous leaf, arrows clamp at the edges, and Tab
  at the last leaf proceeds into the body. Grouped headers have distinct
  group-to-leaf and nested-group targets and must not be inferred from the
  flat rule.

## 17. Round-9 state event refinement

- `applyColumnState` batches width updates into one `columnResized` event when
  at least one resolved width changes. Round-11 dual-side measurement supersedes
  the earlier provisional payload reading: `columns` contains only requested
  ids whose final effective width changed, in first-occurrence order, and
  multiple changed columns set `column: null`. Unchanged requested ids are
  omitted. If every width is unchanged, neither explicit `state` nor
  `defaultState` emits a resize event.
- For a request containing width, pin, visibility, order and sort work, the
  settled v37 order is resize, pin, visibility, moved/order, then sort.
  OpenGrid follows that kind order; the known `columnMoved` emission gap can
  still remove the moved event without changing the relative order of the
  events it does emit.
- Repeated colIds can produce two reference visibility/pin/sort emissions in
  cases where OpenGrid currently coalesces the same final kind into one. This
  is deliberately not replaced with naive per-entry emission: ordinary
  different-column batches must stay coalesced, and some reference visibility
  traces report intermediate targets that conflict with the final state.
  The complete synchronous/asynchronous reduction remains a registered event
  parity gap; final state and ordinary batch payloads are covered.
- An inactive remembered `NaN` index has a second event quirk: every later
  `applyColumnState`, including `state: []` or an unrelated hide/width, can
  emit one additional `sortChanged` whose `columns` lists the `NaN` memory ids.
  Repeating the request repeats the event; finite or absent inactive indexes
  do not do this, and unrelated visibility API calls do not. When the same
  request also changes sorting, the reference includes the active sort id and
  the `NaN` ids in one event. Round 10 implemented this delayed event path:
  empty and unrelated apply-state requests now recompute affected ids, while
  model/memory changes alone determine whether the store version bumps.

## 18. Round-10 event and width boundaries

- Public `sortChanged` identity data is `columns` only; singular `column`,
  `columnId`, and `id` are absent. Its source is `api`, `uiColumnSorted`, or
  `columnMenu`. API reduction includes index normalization and inactive-memory
  changes; ordinary header/menu reduction reports user-visible additions,
  removals, direction changes and cleared inactive memory instead.
- UI sort activation materializes consecutive `sortIndex` values. A later API
  merge therefore does not report an unchanged column merely because its
  internal index was previously omitted. Definition commits report existing
  columns affected by reconciliation, not newly added active columns.
- Reset restores width, pin, visibility, order, sorting and inactive memory.
  Dirty reset emits actual `columnResized`, `columnPinned`, `columnVisible`
  and `sortChanged` changes before `columnsReset`; clean reset emits only the
  latter. All carry the initiating source and reset has no `column` key.
- `moveColumns` emits one batch: one facade plus `columns: [id]` for a single
  id, `column: null` for multiple ids, `toIndex`, `finished: true` and `source`.
- Direct `setColumnWidths` emits for every resolved request batch even when
  the final width is unchanged or below `minWidth` and rejected. In contrast,
  `applyColumnState` is silent unless the final effective width changes and
  reports only the changed ids. Direct requests preserve duplicate ids in the
  event's `columns`; apply-state duplicates are reduced to their changed final
  ids. Effective width falls back to explicit seed width, then `initialWidth`
  for the reset baseline, and then the default.
- Implicit `minWidth` is `36`. Apply-state writes below the effective minimum
  leave the old width unchanged; equality is accepted. Values above `maxWidth`
  clamp to the maximum. Direct width APIs preserve the current width on a
  below-minimum rejection but still emit.
- `autoSizeColumns`/`autoSizeAllColumns` and menu autosize use source
  `autosizeColumns`. Menu pin and reset use `columnMenu`.
- `ensureColumnVisible` does not unhide a hidden column and emits no state
  event; any horizontal scroll behavior belongs to the viewport layer.

## 19. Round-11 width, reset and movement boundaries

- `NaN` widths are rejected without changing the current width. Apply-state
  reports no event for a rejected-only request; the direct API retains its
  normal request event. The implicit maximum is `Number.MAX_SAFE_INTEGER`, not
  a viewport-sized cap; positive `Infinity` clamps to that value.
- Direct width requests are not reduced to the last duplicate before
  validation: after a valid occurrence of an id, any later invalid occurrence
  invalidates that id for the whole batch, leaving its previous width. Direct
  event `columns` preserves repeated request ids and `flexColumns` is `[]`
  when no flex layout participates. Apply-state duplicate semantics remain a
  separate final-state reduction.
- `initialWidth` is a reset baseline only when explicit `width` is absent.
  Updating an existing definition's `initialWidth` does not overwrite the
  user's current width, while a changed explicit `width` does follow the new
  definition. Reset prefers explicit `width` and otherwise `initialWidth`.
- Mixed show/hide updates coalesce into one `columnVisible` event whose
  `visible` key is present with value `undefined`, singular `column: null`.
  Apply-state ids follow the current column-model order, direct
  `setColumnsVisible` ids preserve request order, and reset ids follow the
  restored definition order. All-show and all-hide batches keep the
  corresponding boolean. Reset uses the same coalescing.
- A definition update to an existing column's inactive `sortIndex` emits
  `sortChanged` for that id. `getColumnState()` and compat serialization can
  expose `sortIndex` without an active `sort` direction. Reset restores the
  baseline inactive index memory, and activating that column later preserves
  the restored priority (for example score `4`, id `5`).
- Reset sort-event ids follow restored definition order, not sort priority.
  Reset order restoration synthesizes `columnMoved` only when an explicit
  move/applyOrder previously changed order and a column's final index differs
  after restoration. Its `columns` use the pre-reset order and exclude anchors
  whose final index is unchanged; the payload has no `toIndex`. Definition
  changes that merely leave store order different from new defs do not set
  this dirty flag.
- For a single id, `moveColumns(ids, toIndex)` with `toIndex >= order.length`
  is a no-op. For a multi-id batch the valid upper bound is the remaining
  column count after removing the moved ids: two of four ids accept `2` and
  ignore `3`. Negative targets are applied by inserting the requested ids in
  reverse order through native `splice(toIndex, 0, id)` on that remaining
  array, including targets before its front. Native numeric conversion also
  makes fractional targets truncate and makes `NaN`/`-Infinity` insert at the
  front. `+Infinity` is a no-op. Location calculation truncates finite numeric
  targets, while `columnMoved` preserves the original `toIndex`, including
  fractions, `NaN`, `Infinity` and negative values. Menu Move Left/Right uses
  source `columnMenu` and the final all-column global index, not a
  pinned-zone local index.
- Menu Clear Sort clears the entire multi-column model on either clicked
  column. Its event reports the other affected active column first and the
  clicked column last when both changed.
- The row-number synthetic column is not part of the menu state store. Its
  interactive width is therefore kept as extra bridge state; turning
  `rowNumbers` off removes that override so a later re-enable starts from the
  fitted default rather than the previous drag width.

## 20. Round-12 definition sync, ordering and pointer boundaries

- Definition widths are normalized through the effective `minWidth` and
  `maxWidth`, including columns without an explicit `width`; `NaN` remains an
  explicit `NaN` rather than being clamped. An existing column with an
  explicit `def.width` is reapplied on every definition sync even when the new
  numeric definition equals the previous one. Thus a user width of `175` is
  restored to `140` by replaying the same `width: 140` definition, and an
  actual current-width change emits one batched `columnResized` with source
  `api`, `finished: true` and `flexColumns: null`.
- Existing columns with a user/current width also reclamp that width when
  `minWidth` or `maxWidth` changes. New columns use the same normalized
  effective width for initial display. `defaultColDef` is a model commit key:
  changing its `width` synchronizes the active definitions and emits the same
  resize batch.
- The reset width baseline contains only explicit `width` or `initialWidth`
  values. The implicit `160` default and an initial min/max-derived display
  width are not reset targets. Consequently, after fresh columns with
  `minWidth: 220` or `maxWidth: 100` are dragged to `300` or `60`, reset leaves
  those current widths unchanged and emits no width-only reset event.
- Every runtime column-definition sync clears `orderDirty`. Definition drift
  alone therefore cannot make a later reset emit a spurious `columnMoved`;
  only a subsequent actual move/apply-order marks the order dirty again.
- For an inactive column, `{ sort: null }` with omitted `sortIndex` preserves
  its remembered index and emits no event. If that column was active before
  the update, clearing its sort also clears the old index memory. An explicit
  `sortIndex: null` clears inactive memory and emits `sortChanged`.
- The sort label flexes through the available header space but retains the
  menu-button end gap and clips overflowing content. Wide header-center clicks
  therefore sort without opening the menu; in a cramped header the center can
  remain on the non-sorting container/gap instead of activating overflowing
  label text. The persistent pointer case covers a wide `Name` header, menu
  open/Escape, an inactive 80px `Id` center, and a sorting 120px `Id` center.

## 21. Round-13 public-state and same-batch boundaries

- Core state snapshots stay neutral and may omit false/null values. Compat
  `getColumnState()` always materializes `hide`, `sort` and `sortIndex`
  (`false`, `null`, `null` respectively when absent), alongside `pinned`.
  Consequently `getColumnState()` followed by
  `applyColumnState({ state: saved })` restores visibility, active sorting and
  inactive index memory rather than treating omitted keys as no-ops. This
  does not claim the full v37 M8+ key surface.
- Duplicate sort entries in one request advance a live active set in request
  order. Activate-then-clear forgets the newly active index; clear with an
  explicit index followed by an omitted-index clear preserves that now
  inactive memory. Definition sync likewise considers whether the column was
  active before that sync: an omitted index on `sort: null` preserves inactive
  memory but clears it for a previously active column.
- Visibility event ids use the final order after `applyOrder`
  previews, while the event itself is still emitted before the
  moved/order mutations. API state and definition `sortChanged.columns` are
  reduced in final column order, independently of request order, previous
  sort priority and inactive-memory write order. Reset already uses restored
  definition order; menu/header event ordering remains separate.
- Repeated definition widths use strict `before !== target` comparison, so a
  repeated `NaN` explicit width emits another resize batch. The `NaN` value
  itself remains an explicit invalid definition width.
- The initial round-13 compact rule covered only 60px leaf headers. Round 14
  replaces it with total-header-width geometry and a continuous sort gap;
  §22 records the measured 36–70px ranges and the 65/66px hit-testing boundary.

## 22. Round-14 same-batch memory, move reduction and header geometry

- `pendingSorts()` follows the same inactive-memory rule as the standalone
  memory pass. An omitted `sortIndex` on `sort: null` preserves the previous
  index when that id was already inactive, including an index staged earlier
  in the same request. A previously active id still forgets its old index, and
  an explicit `sortIndex: null` clears it. Thus clear-then-activate duplicates
  retain remembered `7` or newly staged `9`; `defaultState: { sort: null }`
  followed by omitted and active duplicate entries behaves identically.
- Negative and non-finite multi-column moves use the reverse native-splice
  reduction described in §19. A 176-case reference matrix over three to five
  columns, arbitrary request order and out-of-range negative targets matched
  v37. Persistent browser cases include `abc/-3`, `abcd/-2`, `abcde/-1`,
  `ace/-2`, `NaN`, `-Infinity` and `+Infinity`, with raw non-finite event
  values checked inside the page before serialization.
- Compact header width is `last.start + last.width - first.start`, so a group
  with two 50px children is 100px rather than inheriting the first child's
  compact state. Movable headers at total width at most 65px use compact
  padding; below 44px the start padding is 4px, otherwise 12px. At 66px and
  wider the normal 30px start padding returns while the sort end gap grows as
  `clamp(width - 62, 0, 12)` until the ordinary 12px gap is reached at 74px.
- Measured menu-button ranges (relative to the header left edge) are:
  36px `[4,20]`, 48px `[16,32]`, 60px `[28,44]`, 62px `[30,46]`,
  65px `[33,49]`, 66px `[34,50]`, and 70px `[38,54]`. The button is 16px wide
  and participates above the overlapping move grip in hit testing.
  At 36–65px the header center hits the menu button, opens the menu and does
  not sort. At 66–80px the center can instead hit non-sorting label/container
  space; the real compact-to-container boundary is 65/66px, not a universal
  68px threshold. This is geometry parity, not a requirement to copy vendor
  internal class names or DOM structure.

## 23. Round-15 non-sortable labels, suppressed menu and default minimum width

- Non-sortable header text uses the same shrinkable, clipped flex label as the
  sort control. A long title therefore keeps the 16px menu button inside the
  cell: measured ranges remain `[4,20]` at 36px, `[16,32]` at 48px, `[28,44]`
  at 60px and `[88,104]` at 120px. Direct button activation opens the menu at
  every width; center activation follows the same 36–65px menu and wider
  label/container split as sortable headers.
- In compact movable headers the overlapping grip is 12px wide rather than
  24px. With the menu button suppressed, a 36px or 48px center click reaches
  the sort control and activates ascending order, matching v37. Tiny-header
  4px start padding applies whenever total width is below 44px, including
  non-movable and pinned single columns; left- and right-pinned 36px columns
  both place the menu button at `[4,20]`.
- The ordinary column minimum width is 36px even when `minWidth` is omitted.
  This was already the core state/definition contract (`MIN_WIDTH = 36`); the
  React/TanStack default sizing and resize handle now use the same value.
  Dragging a 60px column left by 30px stops at 36px in both public state and
  rendered width. Explicit `minWidth` and `maxWidth` continue to take
  precedence.

## 24. Round-16 resize events, viewport submenus and chooser synchronization

- The implicit maximum column width is `Number.MAX_SAFE_INTEGER` in definition
  state, TanStack sizing and pointer resize handling. A 1100px definition or API
  width therefore renders at 1100px, and a 900px column can be dragged to
  1020px without crossing the former 960px renderer ceiling. Explicit
  `maxWidth` still wins.
- Pointer resize emits `source: 'uiColumnResized'`, `finished: false` during
  movement and one final `finished: true` on release. Each event contains only
  the actively dragged column in both `column` and `columns`; unchanged columns
  are not rebroadcast. Releasing at the final width still emits the completion
  event because the UI path does not suppress an unchanged final entry.
- `resizable: false` is mapped through the compat column boundary. It inherits
  through `defaultColDef`, while an individual `resizable: true` leaf can
  override the default and restore its handle.
- A right-pinned column's handle starts at local x `-3`. Dragging left widens
  it and dragging right narrows it. Focused-header `Alt+ArrowLeft` /
  `Alt+ArrowRight` use the same reversed direction at v37's 2px keyboard step;
  the dedicated resize button retains its 8px arrow-step behavior.
- Nested menu layers use fixed positioning for viewport-space placement. A
  right-edge submenu can therefore flip left and remain clickable instead of
  adding its parent's offset a second time.
- An open chooser subscribes to column-state changes. External visibility API
  calls and reset immediately update `aria-checked` and the native checkbox;
  closing or switching surfaces unsubscribes. Clicking a group's text label
  toggles its filtered leaf columns without changing expansion state.
- At 36px, pointer-down on the visible menu button can also start the existing
  header move gesture after the drag threshold. Dragging to the score header
  moves id to the end in both implementations, while a plain button click
  still opens the column menu.
- Persistent coverage lives in `column-menu-round16-resize.spec.ts` and
  `column-menu-round16-interactions.spec.ts`. The known `minWidth: 20` probe
  still has equal public state width (20) but a 32px reference DOM floor under
  the Quartz theme; that theme-level rendering difference is unchanged.
  Definition-sync default column order remains in the previously registered
  residual-difference ledger.

## 25. Round-17 live definitions, transformed popup parents and resize lifecycle

- Chooser synchronization compares the complete neutral chooser tree, not only
  visibility, width and sort state. Renaming a header, adding or removing a
  leaf, or changing grouping therefore notifies an open chooser and rebuilds
  its rows. Group and select-all callbacks read that same live tree, so an
  action immediately after a definition update targets the current leaves.
  Surviving groups retain their expansion state, removed ids are discarded,
  and newly introduced groups expand unless contract selection mode starts
  with all groups collapsed.
- A transformed, filtered or perspective popup parent establishes the fixed
  positioning containing block. Popup layers measure their actual containing
  block origin after ensuring popup CSS is present, then subtract that origin
  from viewport-space coordinates. Root menus, nested menus and chooser layers
  share this correction; the ordinary untransformed path is unchanged.
  Reference popups are absolute within the popup parent while OpenGrid keeps
  its fixed viewport-layer structure, so exact coordinates can differ even
  when both root and submenu stay inside the viewport and remain actionable.
- Pointer resize tracks the active `pointerId`. Moves and release/cancel from
  any other pointer are ignored. `Escape` finishes immediately at the current
  width with one `finished: true` event, removes document listeners and ends
  the gesture, and later movement or release cannot change the width.
- A pointer frame that clamps to the already-current minimum or maximum does
  not emit another `finished: false` event. Actual width changes still report
  during the drag, and releasing without movement reports one final
  `finished: true` event at the starting width.
- Persistent coverage lives in `chooser-tree-state.test.ts` and
  `column-menu-round17.spec.ts`. Chooser/menu coexistence remains a separate
  multi-surface observation; double-click autosize is covered by §26.

## 26. Round-18 popup revision, resize cleanup and visibility columns

- Chooser positioning treats `positionVersion` as a measurement revision.
  Page scroll, viewport resize and `ResizeObserver` changes recompute both the
  target placement and the actual fixed containing-block origin, so a
  transformed `popupParent` no longer retains its previous local origin and
  double-subtracts the scroll delta.
- A resize handle owns at most one active `AbortController`. Pointer release,
  Escape and unmount all remove the document listeners and release pointer
  capture when available; destroying the grid mid-drag therefore cannot leave
  a page-wide Escape listener. A second pointerdown while a gesture is active
  is ignored.
- Every `columnMenuVisibleChanged` event materializes `column`. Ordinary menu
  events use their menu column; a chooser opened by the menu uses that same
  launcher column for open, menu-close and chooser-close events; direct
  `showColumnChooser()` / `hideColumnChooser()` uses `null`. Each popup kind
  remembers its own opening column for the close event.
- v37 has one stale-context exception in the same API: replacing an open
  `id` menu directly with `showColumnMenu('name')`, without closing first,
  makes a later city-menu Choose Columns handoff report `id` for chooser
  visibility and the menu close. OpenGrid reports the current city launcher.
  Normal open/close sequences and a fresh handoff match; this exceptional
  repeated-open stale state is intentionally not modeled.
- Double-clicking a resize handle emits the two existing zero-move
  `uiColumnResized` completions followed by one `autosizeColumns` completion.
  The autosize callback respects `suppressAutoSize` and the live
  `skipHeaderOnAutoSize` option. Persistent coverage checks event order,
  finished flags, suppression and an actual width decrease, not exact pixels.
- Canvas autosize remains an independent content-measurement approximation:
  it measures header/body text plus its configured padding, not the full
  reference header chrome. Exact reference widths such as `Id` measuring to
  88 are therefore not promised. Below-minimum measurements clamp to the
  effective minimum under §27, so a short header can stop at that minimum
  (36 by default) instead of retaining its previous width. Longer labels
  shrink on both sides but need not land at the same width. This applies
  equally to double-click, menu and API autosize paths.
- The 36px menu-button transient visibility pair and live-order/Escape
  difference belong to the shared reorder model. OpenGrid previews placement
  and commits on release, so Escape cancels the pending move; this is not
  changed only for the compact button. Chooser row order after
  `moveColumns` while open also remains a separate unimplemented layout-sync
  feature.

## 27. Round-19 autosize bounds and popup lifecycle edges

- Autosize measurement normalization is distinct from explicit width-write
  validation. A measured width below the effective `minWidth` clamps to that
  minimum and one above `maxWidth` clamps to the maximum; this applies to
  double-click, the menu autosize item and `autoSizeColumns`. Direct width
  APIs and apply-state retain the below-minimum rejection described in §18.
  In the shared fixture, v37 and OpenGrid both finish at 240 for double-click,
  180 for the menu action and 200 for the API call.
- A resize pointerdown attempts pointer capture before installing the active
  gesture controller. If capture throws for a synthetic or invalid pointer,
  no document listener or permanent active lock remains; a later real drag
  still works. Successful capture retains the existing cleanup behavior.
- Definition removal dismisses an open menu only when its column existed and
  was visible immediately before the sync. Hiding a column does not close its
  menu. v37 also leaves that orphan menu open if the already-hidden column is
  then removed from `columnDefs`, so OpenGrid deliberately does not dismiss
  in that case. Removing the launcher of a menu-initiated chooser does not
  use this menu-only rule.
- Destroying an open menu or chooser emits the queued API-listener close with
  the remembered launcher column (`null` for a direct chooser) and
  `api.isDestroyed() === true`. The popup is dismissed before the destroyed
  gate closes. Option callbacks still skip events after destroy, including
  the close callback; the earlier menu close emitted during Choose Columns
  handoff is unrelated and can still have been delivered.
- Replacing an already-open chooser with another `showColumnChooser()` emits
  the old chooser's `visible:false` with its remembered column, then the new
  `visible:true` with the replacement request's context. This same-kind
  replacement does not change the registered cross-surface residual: v37 can
  keep a menu and chooser open simultaneously in the interleavings listed
  in §15, while OpenGrid currently makes those surfaces exclusive.

## 28. Round-20 autosize eligibility and reactive definition visibility/pinning

- Autosize eligibility is decided before measurement. Hidden columns, columns
  with effective `suppressAutoSize: true` (including `defaultColDef`
  inheritance), and unknown ids are excluded from `autoSizeColumns`,
  `autoSizeAllColumns` and the menu autosize-all path. A per-column
  `suppressAutoSize: false` overrides the inherited default. If no requested
  id is eligible, nothing is measured, no width changes are written and no
  `columnResized` event is emitted. In a mixed batch, the event's `columns`
  contains only eligible measured columns; repeated request ids do not
  duplicate the resulting event batch.
- An explicit boolean `hide` on an existing leaf definition is reactive on
  each effective `columnDefs` sync, including `hide: false` revealing a
  currently hidden column. Omitting `hide` preserves current visibility, and
  `initialHide` only initializes a newly added column and supplies the reset
  fallback; it is not a reactive hide update. As with other explicit reactive
  definition fields, the same explicit value can reassert itself on a later
  definition commit after an API visibility change.
- Multiple definition-driven visibility flips coalesce into one
  `columnVisible` event with `source: 'api'` and definition order in
  `columns`. A single flip uses that column as `column`; mixed show/hide
  directions leave `visible` undefined, while a uniform direction uses the
  requested boolean. No event is emitted when an explicit definition value
  agrees with the current state.
- An explicit `pinned` on an existing leaf definition is likewise reactive on
  every sync. `true`/`'left'` and `'right'` assert that side; `false` and
  `null` unpin. Omitting `pinned` preserves the current pin, and
  `initialPinned` only initializes a newly added column and supplies the reset
  fallback. An explicit `pinned: false` or `null` also prevents fallback to
  `initialPinned` for a new column. After an API pin/unpin, retaining the same explicit definition
  value reasserts it on the next commit. Actual pin flips coalesce into one
  `columnPinned` with `source: 'api'`, definition-order `columns`, `column`
  only for a single-column batch, and `pinned: null` for mixed directions.
- Within one effective definition commit, emitted event kinds follow
  `columnResized → columnPinned → columnVisible → sortChanged`. Pin and
  visibility mutations no longer bump React subscribers midway through the
  commit; all actual state changes contribute to one final bump. Events are
  still delivered asynchronously by the normal event bus, so listeners
  observe the completed definition state rather than intermediate mutations.
- Consequently, setting `hide: true` through `columnDefs` before deleting the
  same current menu column has the same orphan-menu behavior as hiding it
  through the API: the subsequent removal does not emit a menu close. The
  visibility-aware removal rule in §27 still applies only to a column that
  was visible immediately before removal.
- Persistent coverage lives in the store/seeder unit tests and
  `column-menu-round20.spec.ts`; the latter exercises direct, all-columns and
  menu autosize, inherited suppression, coalesced hide and pin events,
  explicit-pin reassertion, initial-only preservation, combined-commit event
  order and hide-then-remove menu lifetime.

## 29. Round-21 definition override precedence and nulls

- Initial visibility distinguishes creation state from the reset baseline.
  At creation, only `undefined` means absent: explicit `hide: null` is an
  explicit show and wins over `initialHide`, while `hide: false` and `true`
  behave literally. The reset baseline instead uses
  `hide ?? initialHide`, so `null` falls back to the initial value. The same
  creation/reset distinction applies to `pinned` and `sort`.
- On an existing column during definition sync, both boolean `hide` values
  and `hide: null` are reactive. `null` behaves as an explicit show
  (`hide: false`) and participates in the normal coalesced visibility event;
  only omitted `hide` and `undefined` preserve the current visibility.
- When merging `defaultColDef` into a leaf, an own property whose value is
  `undefined` is ignored and the inherited default remains. Defined `false`,
  `null`, empty strings and other explicit values still override the default.
  This applies to all leaf definition properties, including `headerName`,
  width, visibility, pinning and autosize suppression, not only menu fields.
  Group nodes continue not to inherit `defaultColDef` themselves.
- `column-menu-round21.spec.ts` covers explicit-hide precedence on initial
  creation, dynamic addition and reset, inherited `initialHide`,
  `undefined` defaults in public state and autosize, and reactive `hide:null`
  coalescing. The effective-definition and seeder unit tests cover the same
  merge rules without requiring a browser.

## 30. Round-22 reset normalization and applyState ordering

- Creation state and reset state are stored separately in leaf seeds. A
  second identical definition commit is therefore a no-op immediately after
  creation, even for explicit `null` reactive fields. After reset restores
  an `initial*` fallback, recommitting those same explicit `null` fields
  reasserts the creation state and emits the normal pin, visibility and sort
  events.
- Reset sort definitions pass through the same sort-index allocation as API
  updates. An omitted index is allocated after the greatest finite explicit
  index, and the active sort model is kept in index order. Clean reset emits
  only `columnsReset`; when reset replaces some sort members, unchanged
  retained columns are not included merely because the model array order
  changed. Inactive `initialSortIndex` values survive creation when
  `sort: null` suppresses the active sort.
- Bulk width and pin updates are emitted in final column-model order. This
  includes `defaultState` and request-order-independent sorting. Duplicate
  ids are processed in request order for last-write-wins state, while their
  resulting event batches follow model order.
- With `applyOrder: true`, an actual order change emits one `columnMoved`
  after resize/pin/visibility and before sort processing. Its `columns` is
  the subset of the pre-change order whose index actually changed, in that
  pre-change order; unchanged anchors are omitted. `column` is null and
  `toIndex` is absent. No move event is emitted for an unchanged order, empty
  state, unknown ids alone or `applyOrder:false`. The bag-level
  `columnOrder`, `columnVisibility` and `columnPinning` fields are ignored by
  v37 even when `state` is non-empty; only `state`, `defaultState` and
  `applyOrder` drive this API. None of those ignored fields reorders, hides,
  pins or emits a move. Controlled UI order changes are distinct from this API
  path and now emit the final `uiColumnMoved` event described in §35.
- `column-menu-round22.spec.ts` covers creation → identical sync → reset →
  post-reset sync, mixed explicit/omitted sort indexes and dirty reset,
  duplicate/applyOrder event ordering, ignored order/visibility/pinning
  fields, and max-width clamping. Store, sort-event, apply-rule and seeder tests retain the
  corresponding edge cases.

## 31. Round-23 moved anchors and sort-membership replacement

- API `applyOrder` and reset moves share the same changed-position rule:
  compare each id's index against the projected next order and report only
  ids whose indexes differ, iterating the previous order. A partial swap can
  therefore report only the two moved endpoints while columns that remain at
  the same index are absent. This is not merely the set of ids named in the
  request.
- Round23 initially gated global priority broadcast to identical membership.
  That prevented equal-length replacement false positives but was still too
  broad for ordinary index-only reordering; the current per-column rule is in
  §32. Equal-length replacement itself remains covered: replacing one sort
  member can move retained ids in the active model array, but that alone does
  not make them event columns when their direction and `sortIndex` are
  unchanged. Added/removed/changed ids are reported in before/after order and
  then ranked by final column order for API/definition events. This applies to
  both `applyColumnState` and reactive definitions.
- An inactive `sortIndex:null` is normalized to absence in the reset baseline
  and during creation, just as it is in live definition-index memory. It must
  not create a `null` versus `undefined` memory diff on a clean reset or the
  next identical definition sync. Finite inactive indexes remain meaningful
  and are restored by reset.
- `column-menu-round23.spec.ts` covers two successive partial `applyOrder`
  moves with anchors, equal-length API/reactive sort replacement, and clean
  reset plus identical sync with inactive null indexes. Round10's move test
  now uses a partial swap, round11 covers null-index normalization, the
  sort-event unit covers equal-length replacement, and the apply-order rank
  unit uses request order opposite the original model to remain falsifiable.

## 32. Round-24 exact sort-event columns

- `sortChanged.columns` is not a broadcast of the active sort-model array.
  Compare before/after entries by column id and include only added, removed,
  direction-changed, or `sortIndex`-changed ids, then apply the separate
  inactive-index memory rules. There is no global order-change expansion for
  API, definition, or reset paths.
- Consequently, moving one column's explicit index past another can reorder
  the model while leaving the other column out of the event. A three-column
  priority swap reports only the two columns whose indexes changed; an
  untouched third column is absent. Two columns genuinely swapping `0` and
  `1` are both reported because both own entries changed.
- The same rule covers duplicate state entries, reactive `columnDefs`,
  inactive memory changes, and `defaultState.sortIndex:null`. In the latter
  case, automatically reindexed active columns and the inactive column whose
  numeric memory was cleared are included; an active column that keeps both
  direction and index is not.
- `column-menu-round24.spec.ts` covers a partial swap and a fresh single-index
  jump through both API and reactive definitions, plus the `defaultState`
  sequence. The synthetic order-only unit case was replaced by explicit
  three-column swap/jump assertions so the test no longer validates the old
  broadcast mechanism.

## 33. Round-25 lock capabilities in menu and chooser

- Only active `lockPosition` values suppress movability. Nullish/false values
  are explicit overrides after `defaultColDef` merging, not locks. This fixes
  menu move capabilities; header drag eligibility is covered in §34. The
  separate positional placement constraints for `'left'` and `'right'` remain
  residual.
- `lockPinned: true` removes `Pin Column` and its adjacent separator from the
  default menu. `false` and runtime `null` leave it available and override an
  inherited true. Programmatic pin/state APIs remain unchanged.
- `lockVisible: true` disables the leaf checkbox and ignores leaf-label clicks
  in the chooser. Group and select-all operations skip those ids, while their
  own checked/indeterminate state is computed only from unlocked matching
  leaves. Thus a hidden locked leaf does not make its group or select-all
  control mixed, and hiding every unlocked leaf yields an unchecked rather
  than indeterminate group. A search whose matches contain no unlocked leaf
  has tri-state `none`; toggling all or its group changes no visibility.
- The leaf's own checkbox still reflects its actual hidden state, including a
  programmatic or initial hide. Locking affects chooser UI only; it does not
  reject `setColumnsVisible`, `applyColumnState`, or definition-driven state.
- `column-menu-round25.spec.ts` covers inherited overrides, menu pin/move
  groups, disabled locked leaves and labels, group/select-all hide and reveal,
  hidden locked state, and `lockVisible:false|null` overrides. Full positional
  locking for `lockPosition:'left'|'right'` remains a registered residual;
  these notes do not mark the entire `lockPosition` option complete.

## 34. Round-26 header drag capability and searched group tri-state

- `suppressMovable:true` and active `lockPosition` values now also set the
  column's header drag capability to false, removing its move grip and blocking
  user drags. Nullish/false `lockPosition` overrides remain draggable.
- This drag capability is separate from `reorderable:false`. A drag-disabled
  column stays in its order lane and remains a drop target. For
  `suppressMovable:true`, v37 still accepts programmatic `moveColumns` and lets
  other movable columns cross it; the new representation preserves both.
- Full `lockPosition` behavior is still not implemented: v37 rejects
  programmatic moves of locked columns, constrains initial and subsequent edge
  placement, and prevents peers from crossing a position-locked column. The
  round-26 change covers only the locked column's own user-drag eligibility;
  it does not activate the complete position-lock ledger entry.
- When a group or ancestor label matches chooser search, whole-subtree tri-state
  calculation uses only unlocked leaves, just like leaf-match searches and
  group toggles. A group whose complete subtree has no unlocked leaf gets a
  disabled checkbox and ignores label/checkbox activation. A mixed group stays
  enabled even if the current search shows only its locked leaf. Select All is
  not disabled merely because every leaf is locked.
- `column-menu-round26.spec.ts` covers drag suppression and nullish overrides,
  programmatic movement with `suppressMovable`, group-label tri-state and
  all-locked-group activation. Order, compatibility projection and chooser
  units additionally cover peer drops, API order persistence and nested
  ancestor-label searches.

## 35. Round-27 projection cleanup, visible slots and drag completion

- Live pin projection starts from a column definition with its initial `pin`
  removed, then reapplies the current store pin. This prevents an unpin from
  leaving the creation-time pin in the rendered definition and re-creating a
  stale pinned order lane even though public column state is already unpinned.
- A group's drag capability is the conjunction of its own setting and every
  descendant's capability. A locked leaf therefore disables its immediate
  group and all ancestor groups, including nested groups, without changing
  pin lanes, `reorderable`, or the group's eligibility as a peer drop target.
- User header moves use the full-order splice semantics documented in §36;
  the API-order `reorderToFront` path in `applyColumnState({applyOrder:true})`
  remains separate.
- A real UI order change emits one final `columnMoved` with
  `source:'uiColumnMoved'` and `finished:true`. `column` and `columns` name
  the dragged leaf, or all leaves when a group was dragged; `toIndex` is the
  first moved leaf's final index in the complete order, including hidden
  leaves. No move event is emitted when the complete order is unchanged.
  Intermediate `finished:false` preview events, Escape/cancel behavior and
  full positional `lockPosition` enforcement remain residual.
- Drop-indicator eligibility follows the validated placement target, not the
  target column's own drag capability. A movable source can therefore show
  the insertion indicator over a `suppressMovable` target and complete the
  move.
- Chooser tree rows and their checkboxes are keyboard-focusable with roving
  `tabIndex={-1}`. On the row itself, Left/Right collapse/expand a group and
  Space toggles the row's leaf visibility or unlocked group leaves. Events
  originating on the checkbox retain native Space handling and do not toggle
  twice; §36 covers checkbox-originated Left/Right and search-to-tree focus.
- `column-menu-round27.spec.ts` covers initial-pin cleanup and visual order,
  ordinary versus nested-locked group drags, interior hidden columns before
  and after unhide, drop indication and the single final move event, and
  chooser keyboard transitions. Focused store, projection, compatibility and
  order tests retain the corresponding edge cases.

## 36. Round-28 full-order UI moves and chooser focus handoff

- Hidden leaves are not fixed absolute slots during a user move. The source
  column or group contributes all of its leaves, including hidden leaves, to
  one move. Those ids are removed from the current complete order and inserted
  before the placement target subtree's first remaining leaf for `before`, or
  after its last remaining leaf for `after`. This applies to pointer drops,
  grip selection and keyboard moves; hidden leaves subsequently appear at the
  same relative position when revealed.
- `uiColumnMoved.toIndex` is the first moved leaf's index in that complete
  order, not its visible index. Group `columns` are also filtered from the
  current complete order, so reordering leaves inside a group changes the ids
  in a later group-drag payload. `applyColumnState({applyOrder:true})` keeps
  its distinct request-order behavior.
- A hidden `suppressMovable:true` leaf does not get discarded from the drag
  capability check: before hidden-leaf projection, any false own/descendant
  drag capability propagates to all ancestor groups. Thus hidden
  `suppressMovable` or position-locked leaves still remove the group grip and
  block group drag.
- Chooser Tab entry from the header preserves the Clear button and works with
  suppressed header widgets as detailed in §37. Up/Down on the tree moves
  focus among rendered rows, and Left/Right expand or collapse a group even
  when its checkbox is the event target, while Space handling remains
  restricted to the row itself to preserve native checkbox activation.
- Round-28 browser coverage exercises interior hidden columns in both
  directions, hidden group leaves and events, reordered group payloads,
  hidden locked descendants, and search/row/checkbox keyboard transitions.
  Definition-sync default order remains the residual recorded in §24.

## 37. Round-29 chooser header-to-tree Tab order

- Forward Tab is handled at the dialog boundary rather than by the search
  input alone. The last visible enabled header control becomes the tree-entry
  predecessor: Search when its Clear button is absent, Clear when a non-empty
  search renders it, Select All when the filter is suppressed, Expand All
  when filter and select-all are suppressed, and Close when all three header
  widgets are suppressed. Tab from that control focuses the first rendered
  treeitem without changing any row or checkbox `tabindex` attribute.
- With zero search matches, the same predecessor keeps native forward Tab
  behavior to the bottom focus guard instead of forcing a nonexistent row.
  A tree row's forward Tab also reaches the bottom guard. The guard is a
  single focusable, `aria-hidden` sentinel after the tree; it does not trap
  focus, and a further Tab can leave the dialog as in v37.
- Browser coverage now checks Search → Clear → treeitem for non-empty search,
  suppressed-filter and fully suppressed-header entry, and the bottom guard
  after a tree row. The round29 splice/event/lock probes found no new
  full-order differences across hidden target edges, multiple hidden leaves,
  nested groups, pinned lanes, reactive overrides or keyboard grip moves.

## 38. Round-30 chooser reverse Tab and menu sort event order

- Activating Clear with Enter, Space or pointer click clears the filter and
  returns focus to Search, including when the Clear button itself unmounts.
  Escape therefore continues to close the dialog immediately after clearing.
- Shift+Tab from the bottom guard focuses the last currently rendered
  treeitem, which is a group when the final group is collapsed. Shift+Tab
  from the tree returns to the last visible enabled header control, or Close
  when all header widgets are suppressed. With zero search matches the guard
  keeps native reverse navigation to Clear. Forward Tab beyond the guard is
  still allowed to leave the dialog.
- An empty column-definition model omits the OpenGrid guard sentinel and Tab
  from Close leaves the dialog, matching the observable v37 focus transition;
  the reference may retain a differently configured empty-grid guard element.
- Column-menu sorting still replaces the active multi-column model, but its
  affected column ids are now ordered by the current complete column order
  and the clicked column is appended last. For model order `[a,b,c]` and
  previous priority `[c,a,b]`, clicking a/b/c emits respectively
  `[b,c,a]`, `[a,c,b]` and `[a,b,c]`.
- `column-menu-round30.spec.ts` covers all Clear activation modes, forward and
  reverse guard boundaries, collapsed groups, zero matches, all-suppressed
  headers, runtime empty definitions and the three menu-sort targets. The
  original AGY focus and sort probes now agree on these observable paths;
  remaining printed differences are tag/attribute representations and the
  separately registered drag/definition-order residuals.

## 39. Round-31 interactive sort attribution and controlled-order intent

- Both menu and header user sorts use the same affected-column ordering:
  other active ids follow complete column order, the actually clicked id is
  last even when its sort direction and model are unchanged, and cleared
  inactive `sortIndex` memories follow in column order after dedupe. Hidden
  and pinned leaves therefore retain the same ranking rules as visible ones.
- Header callbacks carry the clicked column id through Core and compat into
  sort advancement. This is required when a multi-sort click on a `desc`
  column produces an empty proposed model: inferring the source from the
  first removed entry would otherwise misattribute every target. With prior
  priority `[c,a,b]`, clicking a/b/c emits `[b,c,a]`, `[a,c,b]` and
  `[a,b,c]` for `uiColumnSorted`.
- A runtime definition update that removes or replaces the focused chooser
  row restores focus to the new treeitem at the same rendered row index when
  one exists. If that index no longer exists or the tree is empty, focus is
  allowed to remain on `body`; this preserves Escape and arrow-key operation
  without forcing a nonexistent row.
- A rejected Core controlled move clears its pending announcement intent on
  the next layout commit. A later external order update equal to the rejected
  proposal therefore cannot announce the old gesture or steal focus. Duplicate
  ids in `columnReordering.order` use their first occurrence, matching the
  other order-state paths.
- `column-menu-round31.spec.ts` covers the three header-clear sources,
  reordered hidden inactive memories, unchanged same-direction menu sorts,
  row removal/replacement and Escape, plus the standalone Core rejection and
  duplicate-order seam. The original round-31 probes match these behaviors.
  The mixed-autosize probe still observes v37 close the menu before its async
  resize event while OpenGrid currently emits resize before menu close; this
  is registered as a minor lifecycle-order residual.

## 40. Round-32 sort cycles, multi-sort memory and transient chooser focus

- An unsorted header starts its `sortingOrder` cycle at the `null` stage. A
  leading `null` therefore advances directly to the first actual direction,
  a trailing `null` wraps to the first direction, and a null-free cycle starts
  at index zero. Empty cycles remain unsorted.
- Shift-click multi-sort still clears inactive `sortIndex` memory in column
  state, but unlike a plain header click it does not append those remembered
  ids to `uiColumnSorted.columns`. The event reports the actual multi-sort
  change/source ids; the clicked desc column clearing to an empty proposed
  model remains attributed through the explicit source id.
- When a focused chooser checkbox becomes disabled through `lockVisible`,
  focus moves to its surviving treeitem so arrow navigation and Escape keep
  working. An explicit connected blur to `body` clears the restoration index
  and later visibility updates do not steal focus back. A removed row remains
  distinguishable from an explicit blur and retains same-index recovery.
  Clicking the chooser title bar suppresses the default mouse-down focus
  shift, preserving the focused treeitem as v37 does.
- Core controlled reorder announcements and grip focus restoration apply to
  synchronous acceptance and transformed orders that preserve the requested
  neighbor placement. The first unsatisfied layout commit clears the pending
  intent, so a rejected move followed by an external order update cannot
  announce the stale gesture. Microtask, timeout and `startTransition`
  acceptance that commits after that cleanup are deliberately not inferred
  to be the original gesture: without an explicit acceptance signal, they are
  indistinguishable from a later external update equal to the proposal.
- `column-state-store-round32.test.ts` and `column-menu-round32.spec.ts` cover
  four cycle forms, Shift-click add/clear with inactive memories, locked
  checkbox focus, title-bar and explicit-blur behavior, and synchronous Core
  acceptance. The original round-32 two-sided probes match on their sort and
  focus sequences; asynchronous controlled-order acceptance remains a
  registered accessibility residual.

## 41. Round-33 default sortability and empty cycle overrides

- The compat facade enables header sorting by default unless the effective
  column definition has `sortable: false`. This matches the menu seeder and
  v37, including `aria-sort="none"` on otherwise unsorted headers; explicit
  `sortable: true` and `false` keep their precedence.
- An explicit column-level `sortingOrder: []`, including one inherited from
  `defaultColDef`, overrides the grid-level cycle and leaves that column
  unsorted on header clicks. It does not fall back to the grid or default
  asc/desc/clear loop. Non-empty column overrides and grid-level empty arrays
  retain their existing behavior. Explicit menu Sort Ascending/Descending
  commands are separate direct actions and still sort when offered.
- Sortable header labels are non-focusable content inside the focusable
  `role="columnheader"` cell. Pointer clicks therefore leave DOM focus on the
  header cell rather than an inner button, and Enter on that focused cell
  advances the same sorting cycle with the same Shift-click multi-sort
  semantics.
- `columns.test.ts`, `sort-cycle-round33.test.ts` and
  `column-menu-round33.spec.ts` cover default/false sortability, empty
  per-column cycles, `defaultColDef` inheritance, a non-empty per-column
  override, header focus and Enter activation.

## 42. Round-34 chooser Home/End and malformed cycle entries

- In the column chooser tree, `Home` focuses the first currently rendered
  treeitem and `End` the last, including when the key originates in a row
  checkbox. Collapsed groups therefore determine the current last item.
  Existing ArrowUp/ArrowDown behavior is preserved.
- Unrecognized runtime entries in `sortingOrder` retain their array positions
  as unsorted stages instead of being removed. For example, `['bogus', 'desc']`
  cycles `desc -> unsorted -> desc`, and `['asc', 'bogus']` cycles
  `asc -> unsorted -> asc`. This normalization applies after choosing the
  explicit per-column or grid-level array.
- `chooser-keyboard-round34.test.ts`, `sort-cycle-round34.test.ts` and
  `column-menu-round34.spec.ts` cover the routing, normalization and real
  two-sided keyboard/three-click sequences.

## 43. Round-35 retained definitions and repeated sort slots

- At runtime, setting `columnDefs` to `undefined` or `null` updates the public
  grid-option snapshot to `undefined` but retains the active definitions for
  headers, column state, open menus and `getColumnDefs()`. This applies through
  both `setGridOption` and `updateGridOptions`; an unrelated option commit does
  not discard the retained view. An explicit `[]` still clears the column
  model. Initial `undefined`, `null` and omitted definitions all start with
  zero columns.
- Interactive sorting remembers the last consumed slot for each column when a
  `sortingOrder` contains repeated directions. `['asc','asc','desc']` therefore
  advances `asc -> asc -> desc -> asc`, while `['asc','desc','asc']` advances
  `asc -> desc -> asc -> asc`; repeated unsorted stages work the same way.
  API/menu/reset/definition writes re-anchor the cursor, and clearing a column
  through an ordinary click on another column drops its cursor. Updates with
  no known column id do not clear cursors and empty `applyColumnState` batches
  still perform their normal sort-memory/event processing. A grid-level cycle
  change retains a cursor whose remembered slot still has the current
  direction.
- Modified chooser navigation keys are not globally ignored: Shift/Control/
  Alt/Meta Home, End and arrows follow the same tree navigation rules, and
  first/last boundary Home/End moves a focused checkbox to its treeitem. v37
  applies the final focus asynchronously, so reading `document.activeElement`
  immediately after `keyboard.press` can report the pre-key checkbox or row.
  Parity assertions must wait for the stable focused element rather than
  treating that transient as a distinct keyboard rule.
- `sort-cycle-round35.test.ts`, `chooser-keyboard-round35.test.ts`, the
  controller/normalize tests and `column-menu-round35.spec.ts` cover these
  transitions, including public-option separation, explicit empty arrays,
  duplicate/null cycles, API and cross-column re-anchoring and stable chooser
  focus.

## 44. Round-36 cursor invalidation scope and custom chooser layout

- The repeated-slot cursor policy is narrower than “any write re-anchors”.
  A plain header click on another column clears every other cursor, including
  an inactive column parked on a `null` stage. Shift+click preserves other
  inactive cursors and drops only a previously active companion removed from
  the multi-sort model. `applyColumnState` clears a cursor only for a known id
  whose entry explicitly writes `sort` (`null` included); another column's
  sort update, an index-only update and `sortIndex: NaN` leave it intact.
  Ordinary `columnDefs` synchronization preserves or clears the cursor using
  the effective-definition comparison in §46; it does not clear every cursor
  unconditionally, and a `defaultColDef` commit has no separate global reset.
- `columnChooserParams.columnLayout` now supplies the chooser tree for both
  `showColumnChooser(params)` and the launching column's menu handoff; the API
  value overrides the ColDef value. Custom group labels and nesting/order are
  retained, while leaves are resolved against the active grid definitions at
  open time. Unknown leaf ids are omitted; explicit empty groups and groups
  whose children are all unknown remain as disabled empty groups. Initial leaf
  labels/`lockVisible` state replace placeholder layout metadata, but later
  definition updates follow the frozen-layout rule in §45. Select-all and
  group toggles therefore act only on leaves in the projected custom tree;
  omitted columns keep their visibility. An explicit `[]` is an empty chooser,
  while an absent/non-array layout uses the full definition tree.
- `sort-cycle-round36.test.ts`, `chooser-layout-round36.test.ts` and
  `column-menu-round36.spec.ts` cover the cursor boundaries, API/definition
  invalidation and both custom-layout entry paths. The earlier dynamic-row
  replacement `Home` discrepancy was reproduced as a timing artifact and is
  discarded: after settled focus both sides follow `ColX -> End: ColD ->
  Home: ColA`.

## 45. Round-37 chooser parameter merging, definition indexes and live layout

- `defaultColDef.columnChooserParams` and a leaf's own
  `colDef.columnChooserParams` merge one property level when both values are
  plain records. Omitted or `undefined` leaf properties inherit the default;
  explicit `false`, `null`, arrays and other defined values replace it.
  `columnLayout` is not deep-merged. The menu handoff then merges the API
  argument over the launching column's resolved params, while direct
  `showColumnChooser()` without an argument still ignores
  `defaultColDef.columnChooserParams`; grid-level `columnChooserParams` is not
  a v37 source.
- Ordinary `columnDefs` sync handles `sortIndex` as part of the column's
  effective definition. Adding or changing it re-anchors that column, while
  re-submitting an unchanged value preserves the cursor. `initialSortIndex`
  follows the same effective-value rule rather than being universally ignored;
  §46 supersedes the earlier round-37 reading. Another column's definition
  changes leave the cursor intact.
- Custom-layout projection preserves every explicit group node, including
  `children: []` and a group whose only descendants are unknown ids. Such a
  group renders with zero leaf descendants, an unchecked/disabled checkbox and
  its own expansion row. Only unknown leaf nodes are dropped. Regular grid
  definitions still treat `children: []` as a leaf; the empty-group interpretation
  is specific to `columnLayout`.
- Header expand/collapse-all visibility tracks whether the original grid
  definition tree contains a group, not whether the projected custom layout
  contains one. A flat original tree with custom groups keeps the widget
  hidden; a grouped original tree keeps it visible even when the custom layout
  is flat or `[]`, including after the original tree changes while the chooser
  is open. When the projected tree has no group ids, clicking that visible
  widget performs no expansion change and its label remains
  `Collapse All Column Groups`.
- Without a custom `columnLayout`, an open chooser follows full definition
  updates: leaves are added/removed/renamed and `lockVisible` changes apply.
  An array custom layout instead captures its initial group/leaf membership
  and lock/disabled metadata for the lifetime of that chooser, apart from the
  Select All display refresh described in §48. Existing leaves
  still refresh their display labels, but later `lockVisible` changes, newly
  active ids and removals do not alter the captured row set or enabled state.
  A newly written `columnChooserParams.columnLayout` does not replace the
  captured layout, and existing expansion state survives the update.
- `sort-cycle-round37.test.ts`, `effective-defs.test.ts`,
  `chooser-tree-state.test.ts`, `chooser-layout-round36.test.ts`,
  `column-seeder.test.ts` and `column-menu-round37.spec.ts` cover these rules.
  The browser spec exercises both official v37 and OpenGrid for `sortIndex`
  (`2` and `null`), partial chooser-param inheritance, empty/unknown-only
  groups, original-tree expand visibility and live custom-layout freezing.

## 46. Definition effective-value reconciliation and invalid sort (round 38)

- During ordinary `columnDefs` synchronization, a surviving column keeps its
  repeated-slot cursor unless its explicit `sort` is present or its effective
  definition changed from the previous commit. Removed columns always lose
  their cursor. Changes to another column do not affect it.
- Effective definitions include inherited `defaultColDef` values. There is no
  global cursor reset merely because `defaultColDef` was committed: equivalent
  defaults preserve cursors, and a changed default only affects columns whose
  inherited value actually changes. A leaf value that overrides that default
  remains unchanged and therefore keeps its cursor.
- Plain nested definition objects are compared recursively by own properties
  against a snapshot saved for every leaf on every definition commit, including
  commits before the first header click. Mutating and re-submitting the same
  object in place is therefore detected even when no cursor was remembered at
  the earlier commit. Keys whose value is `undefined` are ignored, so a missing
  key and an explicitly `undefined` key are equivalent at every depth. Arrays
  use reference/element identity: a fresh array compares length plus each
  element with `===`, meaning equal fresh arrays of primitive elements preserve
  the cursor while fresh object nodes in arrays, notably
  `columnChooserParams.columnLayout`, re-anchor it. Reusing the same array
  reference preserves the cursor even when that array is mutated in place.
  `===` also means unchanged `NaN` re-anchors (`NaN !== NaN`), while `0` and
  `-0` compare equal and preserve the cursor. Non-plain objects such as
  functions compare by reference.
- This also supersedes the round-37 provisional `sortIndex`/`initialSortIndex`
  rules: unchanged values preserve the cursor, while adding or changing either
  value changes the effective definition and resets it. An explicitly written
  `sort` still resets it on every definition commit, including an unchanged
  direction.
- Unlike `applyColumnState`, an invalid explicit `sort` string in `columnDefs`
  is a definition clear. v37 clears that column's current sort and emits
  `sortChanged` with source `api` and that column, and its next header click
  starts a new cycle. Invalid `sort` in `applyColumnState` remains ignored
  without an event.
- `sort-cycle-round38.test.ts` covers changed and unchanged definition values,
  cross-column isolation, defaults, nested objects and array identity.
  `column-seeder.test.ts` covers the invalid definition sort mapping.
  `column-menu-round38.spec.ts` checks both v37 and OpenGrid for effective-def
  synchronization, the invalid-sort event and layout-array identity.

## 47. Round-39 comparator primitives, live chooser locks and creation sort

- The §46 comparator ignores explicitly `undefined` properties and uses `===`,
  not `Object.is`. Its plain-object snapshots are refreshed for all leaves at
  every synchronization, rather than only after a click creates a cursor.
  `sort-cycle-round39.test.ts` and `column-menu-round39.spec.ts` cover pre-click
  in-place mutation, missing versus `undefined` keys, unchanged `NaN`, signed
  zero and nested values.
- In a custom-layout chooser, the captured row's enabled state can remain stale
  after `lockVisible` changes, but its checkbox and the group/select-all paths
  still enforce the live leaf capability. A now-locked leaf is a visibility
  no-op and emits no `columnVisible` event. `chooser-tree-state.test.ts` and the
  round-39 browser spec exercise direct leaf toggles and batched group/global
  visibility updates.
- When a custom-layout leaf disappears from the active definition tree, its
  displayed checked state is frozen at the value immediately before removal.
  The captured row remains present; removing and later re-adding the same id
  does not reconnect that row to subsequent visibility changes. Thus a row can
  remain checked while `getColumnState()` reports the readded column hidden.
  This display snapshot applies only to array custom layouts and lasts until
  that chooser closes; the full tree tracks live removals and hidden state.
- For a newly created column, an invalid non-null `sort` value falls back to a
  valid `initialSort`, while explicit `sort: null` suppresses `initialSort`.
  Reset has a separate rule: an invalid explicit `sort` resets to no sort even
  when `initialSort` is valid. The compatibility seed therefore preserves the
  creation fallback without treating it as the reset baseline. Existing-column
  invalid `sort` commits still clear the current sort as described in §46.
- `column-seeder.test.ts`, `sort-cycle-round39.test.ts`,
  `chooser-tree-state.test.ts` and `column-menu-round39.spec.ts` cover the
  mapping, reset baseline and both v37/OpenGrid browser behavior.

## 48. Round-40 sparse holes, detached baseline and Select All locks

- Definition arrays are compared by numeric index rather than
  `Array.prototype.every`, so a sparse hole reads as `undefined`. A sparse
  array and an equal-length dense array with non-`undefined` elements therefore
  re-anchor the sort cursor, while sparse versus explicit `undefined` slots
  preserve it.
- The chooser's initial hidden set is cloned when the custom-layout state is
  created. Without that copy, removing a hidden column mutates the same set
  before the subscriber records the detached row's pre-removal value.
- Select All tri-state and toggle direction resolve `lockVisible` from current
  column seeds on every store update. Active leaves therefore enter or leave
  the actionable set immediately; removed seeds retain their captured lock.
  Row and group rendering still uses the frozen layout metadata, and direct,
  group and global actions still filter live locked leaves.
- v37's disabled metadata is event-scoped rather than fully live: a later
  `lockVisible` definition change alone leaves existing rows stale. See §50
  for the scoped refresh caused by descendant visibility changes. The detached
  row's local checkbox flip after a no-op click remains a display-only residual.
- `chooser-tree-state.test.ts` covers the initial-set alias and both lock
  directions; `sort-cycle-round39.test.ts` covers sparse arrays.
  `column-menu-round40.spec.ts` checks those rules in both v37 and OpenGrid,
  including remove/readd followed by a no-op click.

## 49. Round-41 detached bulk directions and no-op Select All display

- Group and Select All actions use the detached display-hidden snapshot not
  only for their tri-state and toggle direction, but also when diffing the
  proposed visibility set. A detached hidden row can therefore make a click a
  no-op instead of hiding surviving visible leaves; after remove/readd/hide,
  the displayed baseline can likewise keep the hide direction even though the
  live readded column is already hidden. Actual visibility mutations and event
  columns still come from the live store and live `lockVisible` capabilities.
- Select All lock resolution falls back to the captured row metadata when an
  active definition seed no longer exists. Removed locked leaves consequently
  remain excluded from its tri-state and action calculation; only active seeds
  follow live lock changes.
- A native click clears the Select All checkbox's `indeterminate` DOM property.
  When the resulting action emits no store update, no render/ref callback would
  otherwise restore it. OpenGrid restores the current mixed state synchronously
  in `onChange`, matching v37 after no-op detached clicks. The detached row's
  own temporary local checkbox flip remains the display-only residual recorded
  in §48.
- `chooser-tree-state.test.ts` covers global/group no-op direction, the
  remove/readd/hide event diff and removed locked leaves.
  `column-menu-round41.spec.ts` checks both v37 and OpenGrid for those paths,
  including the persistent Select All indeterminate state.

## 50. Round-42 scoped group lock refresh and live action targets

- In an array custom layout, changing `lockVisible` by itself still does not
  refresh existing leaf disabled metadata. When an active leaf's hidden state
  changes between chooser synchronizations, that changed leaf does adopt its
  current lock value. Leaves whose visibility did not change keep their prior
  disabled display, even when a sibling updates.
- A group whose subtree contains a changed leaf refreshes its whole-subtree
  lock snapshot for checked, mixed and disabled calculations. Its ancestors
  refresh as well, but a nested group without the changed descendant keeps its
  previous snapshot. This applies to chooser clicks, Select All and external
  visibility APIs; it is not a general live definition tree.
- Group toggle direction uses that group's frozen or refreshed lock snapshot.
  The columns selected for mutation instead come from the live lock tree, and
  the final store diff filters currently locked seeds. A newly unlocked leaf
  therefore participates in the first group click even before its stale row
  metadata has refreshed. Missing seeds retain the captured lock fallback.
- `chooser-group-round42.test.ts` covers first-click targets, descendant and
  all-locked group recovery, changed-leaf metadata and nested refresh scope.
  `column-menu-round42.spec.ts` checks the same rules in v37 and OpenGrid.
  The group checkbox's native DOM `indeterminate` property can still differ
  transiently; the semantic `aria-checked`, operations and emitted columns
  match.

## 51. Round-43 group identity, detached clicks and search remounts

- Group nodes use stable tree-path ids even when their definition `colId`
  collides; leaf rows keep the real column id. Duplicate group ids therefore
  have independent toggles, expansion state, snapshots and React keys, while
  repeated leaf ids across groups then retained their existing behavior;
  §59 replaces that leaf behavior with forest-wide deduplication.
- When a searched group has no actionable matching leaf in its stale lock
  snapshot, its reveal/hide direction falls back to every matching leaf,
  including currently locked metadata. A hidden matching leaf reveals and a
  visible one hides; an empty actionable set must not implicitly reveal.
- A detached row keeps its captured identity after the same id is readded.
  Its visibility changes do not refresh ancestor lock snapshots, and snapshot
  rebuilding, Select All and final show/hide filtering continue to use the
  captured lock rather than the readded live seed.
- A group click records the resulting checked direction. If no active
  descendant visibility change occurs, that direction survives no-op clicks
  and detached-only events, so a second click hides the currently displayed
  visible leaves. An active descendant visibility synchronization clears the
  override for that group and its refreshed ancestors. This also restores the
  normal mixed state after a surviving sibling changes.
- Changing the chooser search remounts matching rows and resolves lock metadata
  once from current active seeds, or from captured metadata for detached rows.
  The refreshed leaf values and all group snapshots remain after clearing the
  search. A later lock-only definition update is again stale until a scoped
  visibility change or another search remount.
- `chooser-group-round43.test.ts` and `column-seeder.test.ts` cover direction,
  detached repeated clicks, search refresh and colliding group ids.
  `column-menu-round43.spec.ts` checks the same sequences in v37 and OpenGrid.

## 52. Round-44 live full-tree state and group expansion identity

- The frozen lock/detached model applies only to custom chooser layouts with
  an array `columnLayout`. A full-tree chooser uses the live definition tree:
  leaf toggles clear the temporary group direction on the next render, search
  does not retain a group-lock snapshot, and later lock/visibility changes are
  reflected immediately.
- Tree-path ids remain the unique row identity. Round 44 introduced explicit
  `groupId` matching for ids unique in both trees, descendant leaf-set and
  label matching, and positional fallback; §53 refines the depth and
  replacement boundaries of that reconciliation. Unmatched new groups start
  expanded unless `contractColumnSelection` is true; matched groups inherit
  their previous expansion state across reorder, insertion and removal.
- Focusing a checkbox transfers focus to its `role="treeitem"` row, so the
  active accessible label is the column/group label rather than the checkbox
  hint. The checkbox itself keeps the visibility hint.
- The first chooser mount always publishes a mount announcement; a request
  clone caused by a synchronous store update no longer suppresses it. The
  initial round-44 post-process/microtask ordering was corrected in round 45
  as described in §53.
- `chooser-expansion.ts`, `chooser-group-round44.test.ts` and
  `column-seeder.test.ts` cover identity matching and live full-tree state.
  `column-menu-round44.spec.ts` checks the two-sided click, search, reorder,
  focus and popup-event sequences.

## 53. Round-45 depth-aware expansion and popup event ordering

- Leaf-set expansion matching is scoped first by tree depth, with a flat
  leaf-set pass as a fallback. This prevents an outer group from inheriting
  the state of a nested group merely because both contain the same only leaf.
- After unique-id and unique-label matching, split/merge fragments whose leaf
  sets are in a subset relation are considered in reverse new-tree order.
  When one old group corresponds to several later fragments, a remaining
  unlabeled/ambiguous trailing sibling inherits its expansion state and the
  leading sibling behaves as a new group. Native group-id observation
  confirmed the same `2,0,1` pattern for an inserted leading fragment and a
  split `M(a), M(b)` update.
- The round-45 final path fallback was replaced in round 46 by namespace and
  occurrence-index matching; see §54. Replaced explicit ids and
  keyed/unkeyed replacements still take the unmatched default instead of
  inheriting from the same tree position.
- Chooser `visible:true` is emitted before chooser `postProcessPopup`; menu
  `visible:true` remains after menu post-processing. A menu-to-chooser
  handoff emits chooser true then menu false before running the chooser
  callback. The common deferred grid event bus already preserves these sink
  call orders, so there is no visible-only microtask gate and pin, visibility
  and sort events from `applyColumnState` retain their natural order.
- `hideColumnChooser()` called re-entrantly during the initial chooser mount
  is ignored, matching the observed v37 behavior: the dialog stays mounted,
  the mount true announcement is not followed by false, and a later API hide
  closes it normally. A synchronous hide immediately after `showColumnChooser`
  returns is not inside that mount guard and still emits true then false.
- The remaining direct chooser-to-menu replacement delta is structural:
  v37 can keep the old chooser surface mounted and emits no chooser close,
  whereas OpenGrid's single popup slot closes it and emits false. The
  programmatic menu's synchronous `postProcessPopup` timing also remains the
  registered difference from §13. Virtualized focus after a focused group
  reorder and native numeric group-id strings are not copied into the
  OpenGrid row-id contract.

## 54. Round-46 label priority, group height and occurrence identity

- A label occurring exactly once among eligible groups on both sides matches
  immediately after unique explicit ids and before leaf-set or subset
  matching. Thus a surviving `M([a])` keeps `M([a,b])`'s state when `X([b])`
  is added, and `G1`/`G2` keep their own states when their leaves swap.
  Duplicate or ambiguous labels still fall through to leaf and fragment
  matching, preserving the `M(a), M(b)` split behavior.
- Leaf-parent groups have height 1 and each containing group adds one above
  its tallest child group. Exact leaf-set and subset matching use this
  bottom-up height rather than absolute tree depth. Wrapping `G1([a,b])` in a
  new `Outer` therefore creates an expanded outer group while `G1` inherits
  the collapsed state; unwrapping follows the inner leaf-parent instead of
  assigning its state to the outer group.
- Final fallback matches explicit ids by `(groupId, occurrence index)` in
  traversal order. The initial unkeyed occurrence fallback was refined to
  remaining-candidate queue order in round 48; see §56. This preserves
  duplicate-id expansion across a peer reorder and follows an unkeyed group
  when a sibling leaf changes its tree-path position.
- `chooser-expansion-round46.test.ts` adds six identity cases and
  `column-menu-round46.spec.ts` checks the split/label swap/wrap/unwrap and
  occurrence scenarios in both ends, including `contractColumnSelection`.
  Round44/45 `ft/gid/glife/exp` probes remained exact after the new ordering.

## 55. Round-47 remaining-label counts and same-label nesting

- Unique-label eligibility is computed from the groups still unmatched after
  the unique-explicit-id pass, not from all groups at the start. An explicitly
  matched `M(id1)` therefore no longer makes an unkeyed `M` ambiguous when the
  latter splits into `M([a])` and `X([b])`.
- A second unique-label pass is scoped by bottom-up height before leaf-set
  matching. Outer and inner groups can both be named `Same`; at their
  distinct heights each remains a unique label and keeps its own expansion
  state when the inner group splits or the outer group loses a leaf. If both
  new fragments repeat `Same` at the inner height, that pass remains
  ambiguous and the trailing-fragment subset fallback still inherits the old
  collapsed state.
- `chooser-expansion-round47.test.ts` covers keyed-label pollution in both
  orders, nested same-label splits, outer leaf loss, contract defaults and
  the repeated-label fallback. `column-menu-round47.spec.ts` checks the same
  behavior through real tree keyboard gestures in both ends. All 18 ambiguity
  scenarios, `a1b/a1c/a10b/a10c`, `a10d`, and the round44–46 expansion
  controls matched; only the two registered definition-order/reset cases in
  the verification probe still differed.

## 56. Round-48 exact-peer relabeling, remaining unkeyed queues and everything events

- Unique-label matching runs again after exact `height:leaves` and leaf-set
  matching. Exact same-label peers consumed by those passes no longer make the
  surviving split fragment ambiguous. For `M(a,b)` plus exact peer `M(c)`,
  followed by `M(a), X(b), M(c)`, the collapsed old `M(a,b)` is inherited by
  `M(a)`, while new `X(b)` and peer `M(c)` start expanded. The same rule
  handles peers on either side of the split, multiple exact peers and nested
  same-label groups at different heights.
- Explicit-id fallback still uses `(groupId, occurrence)`. The final unkeyed
  pass instead pairs only old and new groups left unconsumed after label,
  height and leaf matching, in their respective traversal orders. Previously
  computed global unkeyed occurrence indexes could point at a group already
  matched by another rule; compacting the remaining queues preserves the
  trailing renamed group's collapsed state without crossing the keyed and
  unkeyed namespaces.
- `columnEverythingChanged` remains observable in v37.0.0 without a runtime
  deprecation warning even though its option declaration is deprecated and
  the parity ledger records that metadata. OpenGrid emits it after subsequent
  definition synchronization, after an effective visibility change, at the
  end of every `applyColumnState` call on a non-empty column model including
  empty or unknown-only state, and immediately before `columnsReset`. Apply
  and reset suppress the separate visibility everything event inside their
  batches; no-op visibility and pin/width/move/autosize operations do not emit
  it.
  Chooser visibility translates its source to `columnMenu`, and both the api
  event bus and `onColumnEverythingChanged` receive the same payload.
- `chooser-expansion-round48.test.ts` and
  `column-everything-round48.test.ts` cover the identity and batch rules;
  `column-menu-round48.spec.ts` checks real chooser gestures and host event
  sequences on both ends. The round48 expansion/deep/verification probes
  matched all reported scenarios except the already observed `e12`
  symmetric 50/50 leaf-swap tie-break: reversing the new leaf order makes the
  two ends agree, so no additional identity rule was inferred from that
  ambiguous case.

## 57. Round-49 empty-model guards and initialization source

- A grid with no leaf columns has no apply/reset everything batch. On
  `columnDefs: []`, omitted definitions or an all-removal model,
  `applyColumnState` returns `false` for empty, unknown-only, default-only and
  empty-object requests and emits nothing; `resetColumnState` also returns
  without `columnEverythingChanged` or `columnsReset`. This guard is based on
  the collected leaf model, so an empty group does not keep the operations
  alive.
- Initial construction differs from a later `sync`: when the initial
  `columnDefs` value is an array, including `[]`, one everything event carries
  `source: 'gridInitializing'`. `undefined`, `null` and absent definitions
  stay silent. The event is queued during construction before callers can
  register a post-`createGrid` api listener, so that listener does not receive
  it; the grid-option callback still receives the asynchronous initial event.
  Later definition synchronization uses `source: 'api'` once the first array
  definitions have appeared, even when the current definitions are absent.
  Before that first array, `undefined`, `null`, absent definitions and
  `defaultColDef` updates remain silent.
- `column-everything-round48.test.ts` covers the initial-array/absent and
  empty-model rules, `create-feature.test.ts` checks the compat wiring source,
  and `column-menu-round49.spec.ts` checks the initial option callback and
  empty-grid apply/reset behavior on both ends. The round49 empty/init probe
  matches all previously differing operations.

## 58. Round-50 empty children are groups, not leaf columns

- Every definition whose `children` is an array is a group, including
  `children: []` and a group that also carries `field` or `colId`. Empty and
  recursively leaf-free groups contribute no grid header, state entry,
  chooser row, find column or apply/reset leaf. `defaultColDef` leaf defaults
  and pending-key diagnostics likewise use group semantics for these nodes.
  Root fallback ids still use the original definition index, so pruning an
  empty root does not renumber later `og-col-N` columns.
- Regular chooser trees omit leaf-free groups, but an array `columnLayout`
  retains explicit empty and unknown-only group rows and their disabled
  checkboxes as before. Expand/Collapse All visibility is based on the
  original definition tree, not on the pruned visible tree: a grid containing
  only empty groups has zero chooser rows but still shows that control.
- Initialization readiness means that an array `columnDefs` has been observed,
  not that any option synchronization ran. Creating with no definitions and
  then updating `defaultColDef`, `columnDefs: undefined` or `null` emits no
  everything event. The first later array, including `[]`, emits
  `gridInitializing`; subsequent array or absent-definition synchronization
  uses `api`.
- `column-seeder.test.ts`, `columns.test.ts`, `effective-defs.test.ts`,
  `normalize.test.ts`, `find-model.test.ts` and
  `column-everything-round48.test.ts` cover these mappings.
  `column-menu-round50.spec.ts` checks mixed/nested/only-empty trees and the
  deferred initialization sequence on both ends. AGY's round50 M1/M2 and
  i01–i10 probes match; the separate `rowNumbers: true` plus empty-defs case
  remains the registered synthetic row-number column boundary.

## 59. Round-51 forest-wide leaf ids and inactive-search empty state

- Group identity remains the tree-path id. A group's own `field`, `colId` or
  `groupId` does not replace that path and cannot overwrite a leaf or another
  group in the rendered tree. Leaf ids are allocated in depth-first definition
  order across all roots, including repeated occurrences of a shared def.
- Suffix allocation avoids every explicit leaf `colId`/`field` present anywhere
  in that definition forest, not only ids already visited. Thus
  `name, name, name_1` becomes `name, name_2, name_1`, and
  `name_1, name, name` becomes `name_1, name, name_2`. The generated suffix
  also avoids ids already allocated earlier in traversal. Section 60 refines
  priority between field-derived ids and explicitly declared `colId`s. An
  array custom `columnLayout` is the exception: its nodes keep raw target ids
  because they refer to existing columns rather than defining new ones.
- Rendered columns, column state seeding, regular chooser leaves, find columns,
  full-row edit enumeration and batch definition lookup use this same identity
  rule. Full-row `editableParams.colDef` and batch value/editable resolution
  therefore reach the originating duplicate definition. Empty `children: []`
  nodes are not enumerated as editable leaves.
- With zero chooser rows, "No matches" is visible only after a non-empty
  search; the initial empty-definition and custom-layout surfaces stay blank.
- Absent `columnDefs` never infer columns from row-data keys. Non-empty
  `rowData` with no definitions initially has no headers, columns, column
  state or find columns, and emits no initialization event until the first
  definition array arrives.
- `columns.test.ts`, `column-seeder.test.ts`, `find-model.test.ts`,
  `normalize.test.ts`, `batch-config.test.ts` and
  `column-menu-round51.spec.ts` cover these rules. The remaining differences
  in the round51 probes are the registered header filler cells,
  definition-order/state-retention cases and OpenGrid's `og-col-N` fallback
  id contract, not duplicate-id collisions.

## 60. Round-52 explicit-id priority, empty ids and inherited edit values

- The forest-wide reservation set contains each leaf's raw `colId ?? field`.
  A separate set contains only explicit `colId` values. A field-derived or
  fallback base id that occurs in that explicit set takes a free suffix even
  before the explicit definition is visited; an explicit duplicate itself
  only suffixes when its base is already used. Consequently
  `field: name, colId: name` becomes `name_1, name`, and
  `field: name, field: name_1, colId: name` becomes
  `name_2, name_1, name`. The same allocator feeds rendered columns, chooser
  state, find and both edit paths.
- `defaultColDef.colId` never enters the effective leaf definition or identity
  allocation. `defaultColDef.field` still supplies cell values and editing
  behavior, but identity uses the leaf's own raw `colId`/`field` provenance.
  Thus two fielded columns retain their own ids under a default `colId`, while
  fieldless columns still display values inherited from a default `field`
  without that default becoming their generated id.
- Empty-string `colId` and `field` are valid public ids. The React table layer
  maps public ids to non-empty internal TanStack ids for column definitions,
  pinning, sizing and header paths, then maps layout and header lookup back to
  the original public id. Public column state, DOM `data-og-col-id`, sorting,
  editing and lookup therefore continue to use `''` rather than an encoded
  value. Empty-string fields participate in id allocation; §61 separates that
  identity role from row data access.
- Batch and full-row editing inherit `defaultColDef.field` for baseline
  reads, write-back metadata and committed field updates. An inherited
  `valueGetter` supplies the editor baseline, and its params receive the
  effective merged leaf definition. `editableParams.colDef` continues to
  reference the originating raw leaf definition.
- A custom layout may deliberately repeat the same raw target id in multiple
  groups. Visibility and group toggles still act on that raw id, while React
  row keys include the flattened occurrence so collapsing one group cannot
  retain or reuse another group's duplicate row.
- `columns.test.ts`, `column-seeder.test.ts`, `batch-options.test.ts` and
  `column-menu-round52.spec.ts` cover these rules on both ends. The only
  remaining differences in the round52 id/edit replay are the registered
  numeric-versus-`og-col-N` fallback ids, repeated-definition state retention,
  header filler layout and intentional circular-definition validation.

## 61. Round-53 empty-id operations and empty-field data semantics

- Public column ids use presence checks, not truthiness. `getColumn('')`,
  `getColumnDef('')`, `ensureColumnVisible('')`, `showColumnMenu('')`, direct
  width changes, apply-state widths and menu launcher handoff all resolve the
  empty id. Header focus memory and keyboard reorder state likewise preserve
  `''` for picked columns, drop targets, auto-scroll bounds, announcements and
  Escape cleanup. Ordinary cell editing accepts the empty column id as well.
- Column identity and row-data access are distinct. `field: ''` still reserves
  the empty base id and participates in suffix allocation, but it is fieldless
  for values: rendered cells and find do not read `row['']`; batch and full-row
  editors open with an empty/undefined baseline instead of that property.
  Batch commit metadata and full-row commit/cancel paths also decline to write
  or emit field-backed value changes for the empty field. A custom
  `valueGetter` remains authoritative when present.
- `autoSizeColumns` distinguishes argument shape in v37. An original string
  `''` is skipped, so `autoSizeColumns([''])` leaves the current width alone;
  the Column object returned by `getColumn('')` is accepted and measured. The
  compat boundary therefore filters only raw string entries equal to `''`,
  before key resolution, and preserves object entries whose resolved id is
  empty.
- `getDisplayNameForColumn` has a related argument-shape edge: the raw string
  `''` returns `''`, while `getColumn('')` returns the real header label.
  OpenGrid mirrors that empty-string special case. Other non-empty raw string
  keys are not a supported equivalent to Column objects in the reference: a
  focused v37 probe threw while reading the missing column definition, whereas
  OpenGrid still has a defensive label/id fallback. That isolated difference
  is unchanged.
- Width eligibility now matches for the empty id, but canvas measurement is
  not pixel-identical in every fixture. The round53 deep probe still reports
  city auto-size width 102 on v37 versus 71 on OpenGrid; this is the general
  text/header-chrome measurement residual, not an empty-id lookup failure.
  Grouped empty-id headers can likewise retain the registered header-text and
  sort-badge difference while column state and sorting match.
- `column-state-api.test.ts`, `columns.test.ts`, `find-model.test.ts`,
  `batch-config.test.ts`, `batch-controller-flush.test.ts`,
  `row-edit-controller.test.ts` and `column-menu-round53.spec.ts` cover these
  rules. The six dual-end browser cases include lookup/width/menu, fieldless
  find and batch writes, argument-sensitive auto-size, and keyboard reorder.

## 62. Round-54 state-id validity and custom-layout field references

- `setColumnsPinned` follows the same raw-empty-string argument rule as
  auto-size: `['']` is ignored for both pin and unpin, including mixed batches,
  while the real Column object or an object wrapper resolving to `''` remains
  valid. `getDisplayNameForColumn(null)` and `getDisplayNameForColumn(undefined)`
  return `''`; the empty string and actual Column-object forms retain their
  distinct behavior from §61.
- In `applyColumnState`, a missing or `nullish` entry `colId` is invalid rather
  than an instruction to mutate columns whose literal public ids are
  `'undefined'` or `'null'`. Such entries are omitted before lookup, ordering,
  width, pin, visibility and sort processing, and make the overall result
  `false`. Valid entries in the same batch, `defaultState`, and valid
  `applyOrder` entries still apply. Other non-nullish values such as numeric
  `123` continue through string coercion and target the public id `'123'`.
- Custom `columnLayout` references are not always public ids. When the layout
  target omits `colId` or supplies `colId: ''`/`null`, a non-empty `field`
  resolves through the current column definitions to the allocated public id.
  This includes a column whose explicit id is `''`;
  `{ colId: 'city', field: 'name' }` keeps the non-empty `colId` as its target.
  `{ field: '' }` and `{ colId: '', field: '' }` resolve to the empty-id column
  in the observed fixture, whereas a missing/nullish field with no usable
  `colId`—including bare `{ colId: '' }`, `{ colId: null }` and
  `{ colId: '', field: null, headerName: ... }`—is omitted from the projected
  layout. Empty groups and repeated layout occurrences retain their existing
  occurrence semantics.
- `column-state-shape.test.ts`, `column-state-apply.test.ts`,
  `column-state-api.test.ts`, `column-seeder.test.ts` and
  `column-menu-round54.spec.ts` cover these rules. The three dual-end browser
  cases pin/unpin empty-id objects, exercise invalid mixed state batches and
  defaults, and compare all twelve `colId`/`field` layout combinations. The
  remaining replay differences are the already-mapped `valueParser` pending
  behavior, unsupported duck-typed argument wrappers, and registered glyph or
  header-text extraction residuals.

## 63. Round-55 first-field lookup and unified layout key resolution

- Ordinary string column keys use the same two-stage lookup in `getColumn`,
  `getColumnDef`, `getDisplayNameForColumn`, menu opening, visibility, pinning,
  width, move, auto-size and reveal paths. An exact allocated `colId` wins;
  otherwise the first leaf in the order captured by the lazy field map on its
  first build supplies the id (see §64; this is not always the latest order).
  This includes inherited `defaultColDef.field` and duplicate explicit ids,
  while swapped `x`/`y` fixtures still resolve `x` to id `x` and `y` to id `y`. Empty `field` values
  do not participate, and an empty key keeps its distinct empty-id behavior.
  `applyColumnState` deliberately does not use this fallback: an unknown state
  `colId` such as `score` remains invalid even when another column has
  `field: 'score'`.
- Custom layouts choose one lookup key per leaf: a non-empty string `colId`,
  otherwise `field`. They first test that same key against allocated ids and
  then against the first matching non-empty effective field in that same lazy
  map. A missing `colId` does not switch lookup to the layout item's separate
  `field`, so
  `{ colId: 'missing', field: 'score' }` stays omitted when neither an id nor a
  field is literally `missing`, while `{ colId: 'score' }` can select the column
  whose field is `score`. Duplicate fields are first-wins, including grouped
  and inherited definitions. This refines §62's initial non-empty-`colId`
  rule. Bare `{ colId: '' }` remains omitted, `{ field: '' }` selects an
  existing empty id, and explicit empty/unknown-only groups still survive.
- `column-menu-field-key.test.ts`, `column-state-api.test.ts`,
  `column-seeder.test.ts` and `column-menu-round55.spec.ts` cover these rules.
  AGY's field-key and deep ordinary probes match; the layout stress probe
  matches duplicate, collision, empty-field and interaction cases. Its
  inherited-default case now has the same rows and visibility, with only the
  registered numeric-versus-`og-col-N` fallback id difference. Full validation
  passes with 128 Vitest files / 1293 tests and 520 Playwright tests.

## 64. Round-56 lazy field-map lifetime and live chooser leaves

- The ordinary key resolver and custom-layout projection share one lazy,
  whole-map field index. An exact allocated id returns without building it;
  the first unresolved non-empty string key (including a layout `field` or a
  `colId` used as a field) builds the map from the order at that moment. Every
  field then keeps that first-match choice until invalidated. Ordinary
  `moveColumns` / `moveColumnByIndex`, pinning, visibility and width changes do
  not invalidate it. Every `applyColumnState` call clears it even when no entry
  changes a value, and `resetColumnState` and definition rebuilds also clear
  it. Thus moving `beta` before the first field read selects `beta`, while
  warming `name` on `alpha` and then moving `beta` keeps `alpha`; after reset,
  another move before the next field read can select `beta` again. This
  supersedes the initial round-55 wording that treated definition order or
  `store.getOrder()` as a universal fallback order.
- An already-open custom layout keeps its frozen row occurrences, but label,
  lock, liveness and external-hidden refreshes use the complete live definition
  tree rather than only the latest layout projection. Prepending another
  duplicate-field column therefore does not make the still-existing frozen
  leaf detached, stale-labelled or immune to external visibility changes.
- A real/stale `Column` object contributes only its own id; extracting that id
  does not run a second string field fallback. Public `setColumnWidths` entries
  select through `key`; an `id`-only entry is ignored by the compat boundary,
  while an explicitly supplied core `id` still takes precedence internally.
  `moveColumnByIndex` validates `from` as an integer in range but delegates
  negative, `NaN`, truncation and out-of-range `to` behavior to the shared
  column-move planner.
- `column-field-lookup-round56.test.ts`, `chooser-live-tree-round56.test.ts`,
  `column-move-round56.test.ts`, `column-menu-field-key.test.ts` and
  `column-menu-round56.spec.ts` cover these rules. The AGY V1/V2/V3, A1/A4 and
  B1/B2 replays match; A2/A3 remain the registered raw-string
  `getDisplayNameForColumn` and invalid-argument defensive differences, and B3
  remains the separately scoped `lockPosition` move-clamping difference.
- Separate residual isolated by the round-56 follow-up probe: after moves or
  `applyOrder`, v37 `getColumnDefs()` does not return the raw option tree; it
  prunes empty groups and recursively orders siblings by current leaf order.
  Round57 established the precise projection in §65 and implemented it. The
  initial suspicion that leaves change groups was disproved; group membership
  is preserved.

## 65. Round-57 cache warming side effects and effective definition tree order

- Opening a custom layout performs its normal field-key resolution, but later
  store notifications for an already-open frozen layout must not re-project
  that layout or resolve its field keys again. The refresh uses only the live
  full definition tree for labels, locks and membership. Consequently a reset,
  apply-state or definition update invalidates the lazy field map without
  immediately re-warming it; a subsequent move before the next field read can
  still change first-match resolution.
- An unmatched empty string and an unmatched real/stale Column object both
  perform the reference's cache-warming lookup before the public read returns
  null. The empty string still has no non-empty field match, and an object id
  extracted from a Column never becomes a second string field fallback. Nullish
  keys, absent controllers and exact allocated ids remain early returns.
- `getColumnDefs()` projects the effective definition tree using the same DFS
  id allocation as the store, including duplicate/shared definitions and later
  explicit-id suffix avoidance. Leaves remain in their original parent groups;
  moving a leaf does not move it into another group. Empty and recursively
  leaf-free groups are omitted. At the root and inside every surviving group,
  siblings are sorted by the minimum current `store.getOrder()` index of their
  descendant leaves. Hidden leaves stay present, pinning alone does not change
  this order, reset restores definition order, and `getGridOption('columnDefs')`
  keeps the original option array. Group nodes are cloned for projected
  `children`; the raw option tree is not mutated.
- `column-defs-projection.test.ts`, `column-menu-field-key.test.ts` and
  `column-menu-round57.spec.ts` cover cache warming, update-triggered rewarming,
  recursive ordering, empty-group pruning, reset, raw-option identity and
  duplicate/shared id allocation.
- Separate object-materialization residual: v37 also returns fresh leaf objects
  with allocated `colId` and computed/current `width`, and can add generated
  `groupId` values to groups that lacked one. OpenGrid's projection currently
  retains its effective leaf objects and supplied group properties. Tree
  membership/order comparisons match the round57 probes; those extra property
  values and their identity semantics need their own focused pass.

## 66. Round-58 definition materialization, group ids and remaining lookup warming

- `getColumnDefs()` now materializes M7 state instead of exposing effective
  leaf objects. Every call returns a fresh root array and fresh group/leaf
  copies; mutating them does not change raw options, the stable column refs or
  later reads. Each leaf owns its allocated public `colId`, current live
  `width`, `pinned`, `hide`, `sort` and `sortIndex`. Visible leaves have own
  `hide: undefined`; hidden leaves have `hide: true`. Active sort is
  `{ direction: 'asc'|'desc', type: 'default' }`, no sort is `null`, and
  `sortIndex` is `null` for a single active sort until multiple sorts are
  active. Widths reflect min/max clamping, explicit/default widths, resize and
  apply-state updates; default width and flex pixel measurement retain their
  separately tracked differences.
- `getColumnDef(id)` is intentionally not this live projection. It returns the
  stable effective copy captured when the column was seeded, and is the same
  object as `getColumn(id).getDef()` but not the raw user definition. Its seed
  clone preserves raw identity provenance, so a field inherited from
  `defaultColDef.field` supplies values without incorrectly becoming a raw
  identity for later duplicate/later-explicit-id allocation.
- Every returned group owns `groupId`. Supplied string ids are preserved except
  repeated occurrences, which receive `_1`, `_2`, ... while avoiding all raw
  explicit group ids. Missing ids use numeric strings in pre-order and avoid
  explicit collisions. Generated ids remain stable across repeated reads,
  reordering, renames and prepends. Definition commits prime the same registry
  even when no `getColumnDefs()` call occurred after the previous update, so a
  newly prepended root group cannot recycle ids from unobserved existing
  groups. An empty `columnDefs` generation resets the counter.
- `defaultColGroupDef` applies to group nodes, not leaves. Its defined properties
  merge beneath defined own group properties, `children` is never inherited
  from it, and explicit `undefined` on a group falls through to the default.
  Raw definitions and defaults remain unmodified. `defaultColDef` continues to
  apply only to leaves.
- The remaining ordinary-key warming paths now follow the same lazy lookup
  rule: stale/object keys passed to `showColumnMenu` and width entries warm but
  are not treated as string field keys; raw `autoSizeColumns([''])` warms before
  that empty string is filtered from actual sizing. Unknown `applyColumnState`
  ids also warm the freshly cleared field map before being rejected. Apply
  state remains strict by allocated `colId`: it returns `false`, skips only
  unknown entries, and still applies valid same-batch entries, `defaultState`
  and valid `applyOrder`.
- `column-defs-projection.test.ts`, `column-seeder.test.ts`,
  `create-feature.test.ts`, `column-state-api.test.ts`,
  `column-menu-field-key.test.ts`, `column-state-apply.test.ts`,
  `effective-defs.test.ts` and `column-menu-round58.spec.ts` cover these rules.
  Full validation passes with 132 Vitest files / 1314 tests and 529 Playwright
  tests; `verify:quick` and `verify:matrix` pass.
- Residual observations: nested-tree prepend has an extra hidden v37 group
  number allocation in the focused probe (`4` REF versus `3` OpenGrid for the
  new nested group) while all old visible ids stay stable; root-prepend
  numbering matches exactly. Definition-rename group ordering, detached
  Column visibility warming, numeric fallback ids and enterprise-only
  row-group/pivot/aggFunc/`cellDataType` materialization remain separately
  scoped.

## 67. Round-59 committed definitions, atomic width batches and group matching

- `defaultColGroupDef` is a definition-commit input. Updating or clearing it
  refreshes the store, chooser and public definition projection and emits the
  usual `columnEverythingChanged` transition, including when `columnDefs` is
  `undefined` but the prior effective tree is retained. `groupId` is not
  inherited from this defaults object; own explicit group ids still are.
- Direct `setColumnWidths` has different bounds semantics from
  `applyColumnState`. For direct calls, any known resolved entry below its
  minimum, above its maximum or otherwise numeric-invalid rejects the entire
  batch before mutation. Unknown entries are skipped and do not reject it.
  Resolved ids still receive `columnResized` events even when the batch is
  rejected or unchanged, and numeric strings are accepted. By contrast,
  `applyColumnState` skips a below-min id individually and clamps an
  above-max id to its maximum while applying other valid entries.
- Generated group ids survive more than exact lineage changes. A unique
  header rename can carry the old id across changed membership; otherwise
  exact lineage and same-depth descendant overlap can preserve it. New
  unmatched groups reuse the lowest free non-negative numeric id not used by
  an explicit or generated group. The registry is primed at install and each
  commit, and an empty definition generation resets it. This is observable id
  continuity, not a guarantee that displayed group order follows the same
  matching operation.
- The public definition tree is a committed snapshot. When definitions or
  leaf/group defaults commit, OpenGrid clones the effective groups, leaves
  and child arrays while retaining raw identity provenance. Mutating the
  caller's raw objects or defaults afterward does not change
  `getColumnDefs()`, `getColumnDef(id)` or stable column definitions. A later
  explicit commit does adopt the then-current input values. `getGridOption`
  still reads live options and is not converted into a snapshot API.
- Coverage includes `column-state-store-round10/11`,
  `column-defs-projection`, `create-feature`, `effective-defs`,
  `find-controller-row-model` and four dual-end cases in
  `column-menu-round59.spec.ts`. Full validation passes with 132 Vitest files
  / 1319 tests and 533 Playwright tests; `verify:quick`, `verify:matrix`,
  parity census/check and generated-doc checks pass.
- Residual observations: shared duplicate groups and swapped leaves can still
  retain different display orders after a definition update while their ids
  match. The chooser's expand-glyph text, the hidden nested-group allocation,
  default width/flex measurement, detached-Column warming and
  enterprise-only materialization remain separately scoped. `verify:m7` is
  not green in this environment: its unrestricted browser step reports 21
  failures in other milestone/non-M7 specs and stops before
  `compat-dist-smoke`; no listed failure is an M7 column-menu spec.

## 68. Round-60 width coercion, group competition and nested definition copies

- Direct `setColumnWidths` reads only `newWidth`; the apply-state path reads
  `width`. Both coerce with `Number(...)`, but their nullish handling differs:
  direct calls validate omitted, `undefined` and `null` like other values, so
  they reject the known batch when the result is non-numeric or outside its
  bounds. With a zero minimum, `null`, `false` and `true` can become `0`, `0`
  and `1`. Apply-state ignores nullish widths, while numeric strings and
  booleans reach the normal per-entry clamp/reject logic.
- Overlap-based group-id retention first lets each unmatched incoming group
  choose the same-depth old group with the largest descendant-leaf overlap,
  breaking equal overlap by the first matched leaf in incoming definition
  order. When several incoming groups choose the same old group, the later
  incoming definition wins and displaces the earlier claimant; the displaced
  group receives the lowest free numeric id. This concerns id continuity, not
  the still-separate displayed group ordering.
- Leaf definition commits recursively copy nested plain-object property
  values. Arrays, functions and class instances keep their references, and
  separate top-level properties do not preserve sharing through a common
  nested object. Group commits retain nested property references while still
  copying the group node and child array.
- Every `getColumnDefs()` read copies nested plain-object properties on both
  leaf and group projections. Mutating a returned projection therefore does
  not alter the committed/seed definition or later reads. Leaf projections
  start from the stable `getColumnDef(id)` seed, so mutating that seed does
  affect later `getColumnDef(id)` and `getColumnDefs()` results; array identity
  remains shared in both APIs.
- Coverage includes `column-state-shape`, `column-state-store-round11`,
  `column-defs-projection`, `create-feature` and three dual-end cases in
  `column-menu-round60.spec.ts`. Column-menu-related validation passes with 48
  files / 399 tests, the full suite with 132 files / 1324 tests, and the full
  conformance browser run with 536 passed / 0 failed. `verify:quick`,
  `verify:matrix`, parity census/check and generated-doc checks pass.
- The carried shared-duplicate/swap display-order differences, chooser glyph
  text, nested hidden counter, default width/flex measurement, detached
  Column warming, numeric fallback ids and enterprise-only materialization
  remain separately scoped.

## 69. Round-61 undefined properties, duplicate widths and root-leaf group numbers

- Leaf and group own `undefined` properties do not have the same projection
  semantics. Leaf seed snapshots and `getColumnDefs()` omit own top-level
  keys whose final value is `undefined`; `defaultColDef` entries with value
  `undefined` likewise do not leak into the effective seed. During default
  merging an explicit leaf `undefined` still falls through to a defined
  default, and the stripping applies to the final merged value. The visible
  leaf projection still explicitly materializes its special `hide: undefined`
  key, so that key is not removed by the generic cleanup.
- Group nodes retain own `undefined` keys. `defaultColGroupDef` merges beneath
  the complete own group object rather than filtering those overrides, so
  explicit `headerName: undefined`, `marryChildren: undefined` and custom
  `undefined` keys shadow defined group defaults and remain visible in
  `getColumnDefs()`. The chooser can consequently show a blank group label;
  its separate expand-glyph text remains a carried presentation difference.
- Apply-state width validation is per entry, not a permanent per-column
  rejection for the whole call. An earlier below-min or non-numeric duplicate
  `colId` entry is skipped, but a later valid entry for that same id still
  applies and contributes the usual final `columnResized` event. Direct
  `setColumnWidths` retains its distinct whole-batch rejection semantics.
- Overlap reconciliation traverses unmatched incoming groups in reverse
  definition order. A later claimant therefore wins an equally ranked old
  group, and a displaced earlier claimant can match its next-best remaining
  old group. Candidate old ids must be available against generated, explicit
  and reserved group ids; explicit `groupId: '0'` collisions no longer get
  overwritten by overlap retention. Final lowest-free allocation still runs
  in forward incoming order.
- Root-level leaves participate in hidden numeric group-id allocation while
  at least one group exists. One root leaf skips one number, two root leaves
  skip two, and hidden leaves behave like visible ones; root position does not
  matter. Each root leaf keeps a stable hidden number across repeated
  `getColumnDefs()` reads and ordinary updates while it remains a root leaf.
  Those previous numbers are reserved at the next reconciliation only while
  the same leaf survives in the incoming forest, including when it becomes
  grouped. Removing the leaf releases its number without reserving it. Thus
  splitting with the root leaf retained starts new groups at `3` or `4`;
  removing that root leaf in the same split starts at `2`.
- When a root leaf becomes a group, its old hidden number is reserved for that
  transition but is not retained by the new group. If the resulting forest has
  no root leaves, the hidden mapping is released immediately, so a later new
  group can take the lowest free number. An explicit incoming group id can
  claim a hidden number first; a root leaf that remains root then receives a
  different hidden number. With no groups in the current forest, hidden root
  mappings clear and the next new group starts from the lowest free id. This
  is separate from the older nested-tree prepend extra-allocation residual.
- Coverage includes `effective-defs`, `create-feature`,
  `column-state-store-round11`, `column-group-id-registry-round61` and three
  dual-end cases in `column-menu-round61.spec.ts`. Browser probes confirm all
  reported round61 property/state/group-id values after excluding the known
  chooser glyph and enterprise-only keys; 14 complex canonical group trees
  match. Full validation results are recorded in
  `round-61-fixes.md`.
- The shared-duplicate/rename/swap displayed-order residual remains: one
  round61 minimal case has the same ids and membership but a different root
  order in the raw `getColumnDefs()` array. Chooser glyphs, nested hidden-group
  allocation, default width/flex measurement, detached Column warming,
  numeric fallback ids and enterprise-only materialization remain separately
  scoped.

## 70. Round-62 recursive object defaults, null width and depth padding

- Every plain-object property on a leaf definition participates in recursive
  `defaultColDef` merging, not only `columnChooserParams`. At each object level
  defined own values win and explicit `undefined` falls through to the default.
  Arrays, functions and class instances remain atomic values, and separate
  top-level properties still merge independently. Group definitions keep the
  shallow `defaultColGroupDef` spread: an own plain object such as `groupObj`
  replaces the default object instead of recursively combining its keys.
- The final leaf definition commit recursively removes own `undefined` keys
  from plain-object nested properties as well as the top level. This cleanup
  does not run again on every `getColumnDefs()` read. Consequently, adding
  `addedUndef: undefined` to the stable seed returned by `getColumnDef(id)`
  after commit makes that own key visible in the next `getColumnDefs()`
  projection. Group nested `undefined` values remain exempt from leaf cleanup.
  This refines the read-time wording in §69.
- Apply-state input preserves an explicit `width: null` as a field that shadows
  `defaultState.width` but contributes no width write. A null-only entry leaves
  the column at its current width while other columns still receive the
  default; after a valid duplicate width, a later null does not restore the
  default. `width: undefined` is different: it is omitted from the entry and
  the default width still applies. Public `getColumnState()` width output
  remains numeric.
- Hidden group-number padding follows leaf depth. For each leaf at depth `d`,
  the forest reserves `maxLeafDepth - d` numbers, including multiple numbers
  for a root leaf beside a depth-two group. This applies even when every group
  has an explicit `groupId` and there are no automatic-group candidates. A
  nested leaf sibling at depth one therefore skips one number when another
  leaf-parent group reaches depth two.
- Previous hidden numbers remain stable across repeated reads. They are
  reserved on the next reconciliation for surviving leaves, including a leaf
  that moves into a group, but mappings are retained only for leaves that
  still need positive padding. Thus a grouped shallow leaf's old number is
  unavailable for that transition and becomes free on the following commit;
  removing the leaf releases it immediately. The older nested-tree prepend
  allocation and displayed-order differences remain separately scoped.
- Round62 coverage adds recursive merge/group-control tests, nested commit
  cleanup and post-commit seed mutation checks, null-width request/application
  tests, `column-group-id-registry-round62`, and three dual-end cases in
  `column-menu-round62.spec.ts`. All four unchanged AGY probes match their
  target scenarios after the fix; the undefined-default probe retains only
  the known numeric versus `og-col-N` fallback-id difference.

## 71. Round-63 padding transition invalidation and DAG copies

- Reconciliation receives every surviving leaf, including leaves whose new
  depth needs zero padding. A zero-count leaf still reserves its previous
  hidden numbers during the transition into an explicit or automatic group;
  the retained mapping is then dropped, so the numbers become available on the
  following commit. This refines the positive-count-only wording in §70.
- Padding state records the leaf depth and overall tree depth associated with
  the old ids. During group matching, all old ids for a surviving leaf remain
  reserved. Moving the leaf deeper while tree depth stays fixed retains the
  deepest suffix, which is the id at the still-needed inner level. When the
  overall tree depth contracts, the old mapping is instead discarded after
  group matching and the remaining padding ids are allocated from the current
  visible-group occupancy. Consequently, a new group introduced in the same
  commit as the contraction takes the lowest free number, whereas one added
  after a separate contraction commit sees the newly allocated padding id.
- A depth increase, a padding-count increase (including return to the root),
  or an explicit group claiming any old hidden id invalidates the whole old
  set for group matching. New automatic groups can then use those numbers in
  that commit. Fresh padding allocation still avoids the stale ids until the
  following reconciliation, producing the observed delayed reuse. Removed
  leaves do not reserve their old sets.
- Tree depth includes childless group levels, not only actual leaf depths.
  Empty groups can therefore leave hidden numbers that affect a real sibling
  group introduced later, even though the empty groups themselves do not
  render or appear in `getColumnDefs()`.
- Plain-property cloning uses an active-ancestor cycle guard rather than a
  permanent WeakMap memo. A cyclic reference still points at the clone of its
  active ancestor, but repeated references to the same non-cyclic object in
  sibling positions receive independent copies. This applies to both
  `getColumnDef(id)` seeds and later `getColumnDefs()` projections.
- Round63 coverage adds `column-group-id-registry-round63`, two clone/cycle
  tests in `effective-defs.test.ts`, and four dual-end cases in
  `column-menu-round63.spec.ts`. The unchanged round63 probes match all M1/M2
  scenarios and `O3_sharedIdentity`; their remaining `O2`, `C1`, chooser-glyph
  and invalid-coercion output is already classified as an intentional atomic
  value rule, probe-selector artifact or carried residual.

## 72. Round-64 low-gap floor for fresh hidden padding

- Fresh hidden padding searches for free numeric ids starting at the number of
  automatic visible-group candidates in the current commit, not at zero.
  Visible automatic groups still allocate from zero and can reclaim low gaps
  such as `"0"` or `"1"`. Explicit group ids are not candidates and therefore
  do not raise this floor; retained old padding is handled by the reservation
  rules in §71 rather than by this fresh-allocation start index.
- The distinction is observable after removing a low group or contracting a
  nested branch. For example, with only `G1: "1"` surviving, a newly added root
  leaf starts looking for padding at `"1"`, skips the used id and takes `"2"`.
  A later `New1` can consequently claim `"0"`, while `New2` takes `"3"`. With
  `G2: "2"` surviving and one current auto candidate, the same rule lets the
  leaf take `"1"` rather than `"0"`; leaving `"0"` free for the next visible
  group. Multiple fresh padding numbers advance from that same floor while
  updating the used set.
- This also resolves a round63 unit expectation that had not been checked
  against the exact simultaneous-add sequence. When `InnerNew` and
  `InnerNew2` are introduced together while the leaf moves from root to depth
  one, the later root-return `InnerNew3` receives `"2"` on both sides. When
  `InnerNew2` is instead introduced in a separate earlier commit, the
  previously observed delayed sequence still produces `"3"`.
- Round64 coverage adds `column-group-id-registry-round64` for delayed and
  double flat gaps, nested multi-id gaps and explicit-group exclusion, plus
  three dual-end cases in `column-menu-round64.spec.ts`. All substantive
  round64 padding probes match after the change; the synthetic-click chooser
  probe still differs only through its DOM click method, while the real
  Playwright-click merged-parameter scenario matches.

## 73. Round-65 shared group/leaf namespace and root-ordered allocation

- Explicit `groupId` values belong to the same allocated-id namespace as leaf
  `colId` and `field` identities. Pre-scanning the definition forest reserves
  explicit group ids for collision suffixing; depth-first allocation then gives
  an earlier node its requested id and suffixes a later duplicate with `_1`,
  `_2`, and so on. This allocation is shared by projection, rendered columns,
  lookup, find, chooser seeding and row-edit prefixes. An automatic group also
  avoids leaf ids, including numeric leaf ids such as `"0"`.
- Padding preservation is narrower than the transitional rule in §71. Before
  group matching, only a surviving leaf whose new `depth + count` equals its
  recorded maximum and whose old ids have no current collision adds its old ids
  to `used`. A depth/count change or any collision invalidates the whole set
  before matching, so those numbers remain available to visible groups in the
  same commit. A leaf whose contracted count is zero drops its mapping instead
  of retaining stale ids.
- Fresh allocation follows root definition order after global header/exact/
  overlap matching. For each root index, unmatched automatic groups in that
  root receive lowest-free ids, then missing padding for that root's leaves is
  allocated; the next root follows. Thus a root leaf `"0"` before one automatic
  group takes a hidden `"1"` and the group becomes `"2"`, while the reversed
  order gives the group `"1"`. With two groups, a root leaf between them can
  force the second group from `"2"` to `"3"`. Nested padding likewise belongs
  to its root and can affect a later root group. The current automatic-group
  count remains the fresh-padding floor from §72.
- Round65 coverage adds six registry lifecycle/root-order tests, four shared
  namespace lookup/allocation tests and three dual-end specs. All round65
  state/reset/sort/pin, group-identity, padding and namespace probes match;
  the remaining probe1 Move Left/Right disabled-state output is the already
  carried adjacent-column/lock-position residual rather than an id mismatch.

## 74. Round-66 pre-order DFS interleaving for fresh ids

- The root-bucket wording in §73 is only the cross-root consequence of a more
  specific rule. Every valid definition node receives a pre-order DFS sequence
  number: a group is ordered before its children, and explicit groups still
  participate in relative ordering even though they do not consume automatic
  candidate ids.
- After global header/exact/overlap group matching and old-padding
  preservation, unmatched automatic groups and all leaf-padding records are
  merged by that sequence number and processed in one pass. An unmatched group
  takes its lowest free numeric id at its own position; a leaf retains eligible
  old ids or allocates its missing padding at the leaf's position. Processing
  all groups in a root before that root's leaves is therefore incorrect when a
  shallow leaf precedes a later inner group.
- Only the leaf's actual positive padding count consumes fresh numbers. For
  example, a leaf directly inside an explicit depth-one group has count zero
  when the deepest branch reaches depth two, so it does not shift a following
  sibling group. Numeric leaf ids remain in the same shared used set and can
  shift group allocation without themselves becoming padding records.
- Round66 coverage adds five registry tests and two dual-end specs for
  shallow-leaf/inner-group interleaving, explicit nested leaves, multi-level
  numeric ids, cross-root order and a multi-commit addition. All substantive
  round66 probe1/3/5 id sequences and the probe2/4 namespace, Find, row-edit
  and real-click chooser flows match after the change; displayed-order resets,
  find fixture row access and the separate row-edit fixture limitation remain
  carried or probe-specific.

## 75. Round-67 shared leaf-only padding and field-id continuity

- A group whose direct children are all leaves emits one padding record for
  the whole group, at the first child's DFS position and at the group's child
  depth. This includes automatic and explicit groups, but not a mixed group
  with any child group, even when that child group is empty, and not root-level
  leaves. The record carries all direct leaf ids for overlap matching.
- Across commits, an old padding chain competes by overlapping leaf ids and
  equal `depth + count`. Matching first requires enough old ids for a positive
  count; a second pass may temporarily claim a shorter chain, and a final pass
  handles zero-count moves. Claimed old ids remain in `used`, while only an
  eligible chain without newly added leaves is retained for reuse. Adding a
  leaf to an existing leaf-only set therefore reserves the old numbers for one
  commit but allocates a separate new chain; dropping or reordering siblings
  can retain the old shared chain.
- Field-only leaves retain their previously allocated ids by field name and
  occurrence index within each grid. A previous id is reused only when it is
  not already used or reserved by the incoming tree; explicit `colId` leaves do
  not inherit this history. The session is shared by chooser seeding,
  definition projection, rendered columns, lookup, Find, batch and row-edit,
  and is reset with an empty `columnDefs` forest. Duplicate fields, dropping
  one duplicate, occupancy by a new explicit/field id, one absent commit and
  cross-root moves were also checked against v37.
- Round67 coverage adds five registry/session tests and three dual-end specs
  for Q2/Q3 initial allocation, sibling drop/add, leaf-only-to-mixed
  transition, field reuse and its explicit-id control, duplicate fields,
  occupied previous ids and empty-forest reset. All substantive round67
  padding and live-consumer probes match; T7/T9 remain the carried
  displayed-order-only differences.

## 76. Round-68 definition-level field identity and hidden-column Find

- Duplicate `field` leaves are matched as individual columns, not by field
  occurrence index. Each history record retains the actual allocated id,
  original explicit `colId`, source definition and a shallow definition snapshot
  with `colId` omitted. A whole-forest matching pass runs before allocation and
  tries source identity, exact non-`colId` definition equality, `headerName`,
  then the sole remaining eligible same-field candidate. Thus dropping,
  swapping or inserting duplicates preserves the surviving definition's id;
  an unrelated new header with multiple old candidates receives the unsuffixed
  id rather than an arbitrary old suffix. A previous explicit custom `colId`
  is not field-matchable, while an explicit `colId` equal to its field can carry
  history after collision suffixing.
- Matched old ids are protected for their incoming columns before any suffix
  loop, including when a newly introduced group or leaf occupies the unsuffixed
  name. Effective/default-merged definitions and definition snapshots retain
  the raw source identity. Find, chooser seeding, projection, rendered columns
  and row-edit enumeration share the pre-match plan; row-edit enumeration does
  not commit its temporary allocation, so a local callback walk cannot overwrite
  full-tree history.
- Padding preservation first handles pure subset matches without new leaves,
  then matches with new leaves. A positive-count overall depth contraction no
  longer retains the old chain; the temporary cross-depth claim remains only
  for a grouped multi-leaf `count = 0` shrink. When exactly one unmatched old
  automatic group and one unmatched incoming group remain, the incoming group
  inherits that old visible id across depth changes, while multiple candidates
  do not get a fallback match. Read-only `getColumnDefs()` projections use the
  same allocators without committing field or group history.
- Find excludes currently hidden leaf columns when extracting text, but their
  ids still participate in normal column allocation and history. Visibility
  changes refresh the existing match model synchronously; removing a collision
  or dropping another duplicate therefore preserves Find navigation, chooser
  hide state and full-row edit targeting instead of resurrecting a renamed id.
- Stable row ids are required when reusing rows across these long differential
  sequences. Without `getRowId`, repeated `columnDefs`/`rowData` commits can
  invalidate AG Grid's positional row identity and produce Find/edit drift
  unrelated to column-id allocation. Round68 adds focused field and registry
  tests plus dual-end browser specs for swap, drop, insertion, collision shift,
  unmatched headers, explicit-to-field transition, padding competition and
  third-commit depth release, hidden-column Find, chooser continuity and
  full-row editing.

## 77. Round-69 match-tier planning and read-only auxiliary walks

- Incoming field-only leaves are planned across the entire definition forest
  before any id is allocated. Source identity is considered for every incoming
  leaf first, then primitive definition equality, then non-empty `headerName`
  equality, and finally the sole remaining candidate. This prevents an earlier
  weak header match from consuming the old column needed by a later source or
  exact match. `undefined` and `''` do not participate in header matching;
  object and function property values are omitted from the exact-match
  snapshot, so fresh inline callbacks, params and class instances do not erase
  otherwise equal primitive definition identity.
- An incoming leaf with an explicit `colId` does not consume a previous
  field-history record and does not protect one from another incoming field
  leaf. It still appears in the next history for subsequent explicit-to-field
  transitions. Find model builds, rendered-option normalization, React Find
  builds and production chooser/store seeding now use their allocation plans
  without committing them. The main definition projection at install and
  committed `columnDefs` updates remains the authoritative history write;
  independent mapper calls still commit by default.
- Unique unmatched-group fallback counts every unclaimed previous group when
  deciding whether exactly one candidate remains, including a candidate whose
  old numeric id is currently occupied by an explicit group. Availability is
  checked only when that sole candidate is claimed. Thus an explicit `3` can
  prevent an old `2` from being treated as unique and leave `1` as the next
  fresh id, matching the reference sequence.
- Round69 probes confirm the explicit-custom-id Find/state desync, phantom
  Find ids, empty-header reuse, weak-match stealing and blocked-group fallback
  cases. FM4/FM5/D6 still print different `getColumnState()` order arrays, but
  their definition-tree `width -> colId` maps are identical on both ends; those
  remain the carried display/state-order residual rather than incorrect id
  allocation. HF6 likewise differs only in an extra Find refresh event, with
  totals, navigation and active ids aligned. Persistent unit and browser
  regressions cover global tier priority, primitive snapshots, explicit ids,
  read-only walks, the blocked-group sequence and Find hide navigation.

## 78. Round-70 equal-cardinality fallback for field and group ids

- After the global source, exact and header tiers, field matching groups the
  remaining incoming leaves by `field`. The old pool contains only unclaimed
  same-field records whose actual ids are not explicitly occupied by an
  incoming leaf and are not reserved by the incoming tree. Fallback proceeds
  only when the number of unmatched incoming leaves equals that available old
  count, for any `k >= 1`; both sides are then paired in incoming DFS and
  previous-history order. Unequal counts leave all of that field's remaining
  leaves to fresh allocation, independently of other fields.
- This preserves the observed one-old/two-new behavior (`name`, `name_1`) and
  reuses two- or three-old histories (`name_1`, `name_2`, and so on). An
  explicit leaf `colId` or group `groupId` can reduce the available old pool:
  with old `name_1` and `name_2`, explicit `name_2` plus one replacement lets
  the replacement inherit `name_1`, while two replacements do not satisfy
  one-to-two cardinality.
- Unmatched automatic groups likewise fall back only when unmatched incoming
  and unclaimed previous group counts are equal and nonzero. Ordered pairs
  call the normal availability-checked claim one by one, so a blocked pair
  falls through to the lowest free id without preventing later pairs from
  retaining theirs. The cardinality check still counts all unclaimed previous
  groups; it does not pre-filter occupied ids from that count.
- Round70 probes cover field cardinality matrices, explicit leaf/group id
  blocking, per-field independence, group two-to-two and three-to-three
  replacement, mixed depth, session writers, Find/chooser flows and multi-grid
  isolation. Persistent unit and dual-end browser regressions cover the same
  final rules, including unequal-cardinality controls. The earlier
  display/state-order, Find event-count and standalone React-host verification
  boundaries remain unchanged.

## 79. Round-71 cross-depth group-overlap ranking

- The leaf-overlap tier considers every unclaimed, available previous group;
  it does not require equal depth. For each incoming group in reverse
  pre-order DFS, candidates are ranked by descendant-leaf overlap descending,
  then previous candidate depth descending, then the first matching leaf's
  position in the incoming group ascending. Thus a larger overlap wins even
  across depths, equal overlap prefers the deeper old group, and only equal
  overlap at equal depth uses the earlier-leaf tie-break.
- This supersedes the earlier same-depth-only description. It preserves
  partial membership continuity through flat-to-nested and nested-to-flat
  moves, two-level depth changes, reversed two-group replacements and
  cross-branch competition. An old id blocked by an explicit group remains
  unavailable, and the later equal-cardinality fallback is unchanged.
- Round71 field fallback probes also passed 21 richer sequences covering
  varying `k`, stronger matches, cross-field numeric suffixes, explicit-id
  blocking, absent commits and multi-field collisions. Session reset/writer,
  multi-grid isolation and reactive visibility controls matched. Probe
  differences limited to definition-object key order are carried display
  order; active Find extraction must use the actual simplified column object
  rather than assuming the reference's `getColId()` method or row-node shape.
- Persistent coverage adds five registry tests and two dual-end browser tests
  for reversed cross-depth pairs, two-level moves, overlap-count priority,
  deeper-candidate preference, three-level shrink and outer-overlap priority.

## 80. Round-72 blocked matches, raw field snapshots and leaf reuse

- Group matching consumes a paired previous group even when its old id is
  blocked by an incoming explicit group or leaf. This applies to unique-header,
  exact-key and leaf-overlap tiers. A blocked incoming group does not enter a
  lower matching tier and does not leave the previous pair available for the
  equal-cardinality fallback; it instead remains pending and receives the
  lowest free id in normal DFS allocation order. Therefore the candidate scan
  in §79 does not prefilter by id availability. Availability controls whether
  the matched old id can be reused, not whether the pair is consumed.
- Field history applies the same blocked-id eligibility rule before the source,
  exact and header tiers, not only during equal-cardinality fallback. An old
  record whose id is claimed by an incoming explicit leaf/group, or by a
  literal field reservation other than its own unsuffixed field id, cannot be
  consumed by any match tier. This preserves duplicate-header matching and
  per-field cardinality when another incoming node blocks one old suffix.
- Field exact/header identity snapshots use the raw leaf `colDef` behind
  `preserveColumnIdentity`, not the effective object merged with
  `defaultColDef`. An inherited `defaultColDef.headerName` does not create a
  header match, and changing an atomic default such as `resizable` does not
  erase a raw exact match. Own leaf headers and `defaultColGroupDef` behavior
  are unchanged.
- Padding overlap distinguishes actual leaf reuse from an id-string collision.
  A field-only incoming leaf participates in old-padding overlap only when it
  matched previous field history and reused that previous id. Explicit or
  positional identities count as continued when the same leaf id existed in
  the preceding committed forest. Thus a one-old/two-new field replacement can
  allocate a fresh first leaf with the old unsuffixed string without retaining
  the old root padding chain. A fresh colliding id also counts as a new leaf
  when deciding whether the old chain may be retained for the next commit.
  Read-only projections still use the last committed leaf set and do not
  update padding history.
- Round72 persistent coverage adds four registry/padding tests, five field
  session tests and three dual-end browser tests. All substantive round72
  probes match after the fixes; probe8's remaining `stateAfterHide` difference
  is the already-carried column-state display order, not a visibility or id
  mismatch.

## 81. Round-73 fresh group leaves, explicit colId exactness and prototypes

- Group matching applies the same leaf-continuity distinction as padding in
  §80. An incoming group's overlap count includes only leaf ids that were
  actually reused from previous field/leaf identity, not a fresh allocation
  that merely has the old unsuffixed id string. Exact-key matching is skipped
  for a group containing any non-reused descendant leaf; its previous group is
  not claimed in that tier. The previous group can still be consumed by a
  later overlap or equal-cardinality fallback under the blocked-pair rules.
  Direct registry callers that omit `reusedLeaves` retain the all-ids behavior.
- Raw field-definition snapshots include a defined `colId`. Consequently an old
  explicit `colId === field` leaf does not exact-match a later field-only leaf
  with otherwise equal properties. It remains eligible for source, non-empty
  header and equal-cardinality fallback matching. An own `colId: undefined` is
  still omitted from the snapshot and behaves like an omitted `colId`.
- Primitive identity properties inherited through the prototype chain were
  initially copied into the raw snapshot. Round74 §82 replaces that mechanism
  with own-property snapshots plus live source-header comparison. Group
  unique-header matching likewise reads the identity source, but the public
  definition projection keeps its prior enumerable-own-property shape: an
  inherited group header is not copied into `getColumnDefs()` output. A header
  produced by `defaultColGroupDef` remains visible publicly; §82 clarifies that
  it does not mask the raw source header during internal identity matching.
- Round73 persistent coverage adds three registry tests, four field-session
  tests and three browser tests covering seven dual-end scenarios. The combined
  identity, field and projection run passes **20 files / 93 tests**. `PR3` is
  not a separate id defect: its complete leaf sequences match, while the
  probe's width-keyed object collapses two OpenGrid `160` widths and the
  REF/OG default widths remain carried. `P2` remains the numeric fallback-id
  residual.

## 82. Round-74 own snapshots, live headers and remaining group candidates

- Leaf exact snapshots contain only enumerable own primitive values whose value
  is not `undefined`; this applies to every key, including `colId`, `headerName`
  and width-like properties. Inherited values are not copied into the frozen
  snapshot. Exact matching additionally requires strict equality between the
  old and new raw source objects' live `headerName`, so inherited versus own
  headers and prototype mutation between commits prevent an exact match. The
  non-empty header tier also reads the live raw source header. Source-object
  identity remains the first tier and is unaffected by header inequality.
- Group merging preserves the raw identity source even when `defaultColDef` or
  `defaultColGroupDef` creates a new effective object. Internal group-header
  matching reads that raw source, while public effective definitions continue
  to expose the default group header. Omitted, `undefined`, `null` and `''`
  group headers all normalize to the same empty-header bucket for identity.
- Duplicate group headers do not require global uniqueness or equal counts.
  Matching first runs same-header exact-key and leaf-overlap passes with the
  existing overlap ranking and reverse-incoming-DFS order. Each still-unmatched
  incoming group then takes the first unclaimed previous group with the same
  normalized header, in incoming definition order. Already consumed previous
  groups are skipped, which lets a later fresh group inherit the remaining
  same-header id after an exact or overlap match. Only then do cross-header
  exact/overlap and equal-cardinality fallback run. Blocked header matches
  still consume both sides without allowing lower-tier reuse of the previous
  group.
- Round74 persistent coverage adds nine registry tests and seven field-session
  tests, plus four browser tests covering twelve dual-end scenarios. All six
  original review probes now have only carried residuals: `P9`, `D7` and `L3`
  are display-order differences with matching id maps, and `D10` is the
  REF `200` / OG `160` default-width difference. The additional cardinality,
  occurrence-order and precedence probes match in ids; some OpenGrid public
  definition arrays retain their known display-order differences.

## 83. Round-75 live definitions and inherited group ids

- Exact leaf matching no longer compares a definition snapshot frozen at the
  preceding commit. It regenerates the own-primitive snapshot from the retained
  raw source on every match, while still comparing live raw `headerName`.
  Eligibility and available-previous checks continue to use the field and
  explicit `colId` recorded at commit time, so mutating those raw properties
  afterward does not rewrite the old column's match eligibility. Source-object
  identity remains the first matching tier.
- Each previous group candidate retains its raw header source. Same-header
  exact keys, overlap filtering and header affinity all read that source live;
  omitted, own `undefined`, `null` and `''` still share the empty-header bucket.
  This applies equally to own and prototype-inherited headers. Public effective
  group definitions and default-group-header projection are unchanged.
- `groupId` is part of preserved column identity, including when inherited from
  a prototype. It participates in explicit/reserved shared column-tree ids,
  group allocation and chooser metadata. Thus an inherited group id such as
  `name` reserves that string against a same-named field leaf, which becomes
  `name_1`; default leaf/group definitions do not erase the inherited value.
- Round75 persistent coverage adds six field-session tests, three group
  registry tests and three browser tests covering five dual-end scenarios.
  Replayed review probes have no remaining id-allocation difference apart from
  the already-carried public definition/state display ordering and default
  width residuals.

## 84. Round-76 source reuse, numeric group ids and zero comparison

- Every committed leaf is retained in field/source history, including explicit
  `colId`-only and fieldless columns. An incoming leaf without an explicit
  `colId` can therefore reuse the previous id by raw source identity even when
  its `field` changed or was deleted, or when the old commit had an explicit
  `colId`. Source matching does not require equal field eligibility. It still
  skips an old id blocked by any incoming explicit leaf/group id; a successful
  source match may reclaim its old id despite an ordinary same-name field
  reservation. Other incoming leaves cannot steal an id claimed by another
  source/exact/header match. Exact, header and equal-cardinality fallback tiers
  retain their committed-field eligibility rules.
- `groupId` normalization treats `null` and `undefined` as omitted and applies
  `String(value)` to every other own or prototype-inherited value. Numeric zero
  and boolean `false` therefore become `"0"` and `"false"` for duplicate suffix
  allocation, shared-namespace reservation, public projection and chooser
  metadata.
- Primitive exact snapshots use SameValueZero: `+0` and `-0` compare equal and
  `NaN` compares equal to `NaN`. Snapshot construction and comparison live in
  `column-definition-snapshot.ts`; this does not change own-enumerable-primitive
  filtering or live-source rereading from §83.
- Round76 persistent coverage adds twelve identity tests and three browser
  tests covering eight dual-end scenarios. Review probes 1, 3 and 4 and the
  dual-grid isolation check have no remaining differences; probe 5's `S6` has
  matching field/width-to-id maps and only the carried public definition order
  difference.

## 85. Round-77 id coercion, source baselines and exact presence

- Leaf `colId` uses the same normalization as `groupId`: nullish values are
  omitted and every other own or inherited value is stringified, including
  `0`, `false`, object `toString()` results and `1n`. Public definitions and
  state therefore contain string ids, and numeric ids collide correctly with
  same-named field and group ids instead of bypassing reservation or state
  serialization.
- Field history retains the unsuffixed allocation `base` separately from the
  current committed `field`/`colId`. An unsuffixed source id can reclaim that
  id from an ordinary incoming field reservation even after its field changes
  and across repeated projections. A suffixed id such as `name_1` or `c1_1`
  cannot bypass an incoming field or group reservation for that exact string.
  Incoming explicit leaf/group ids continue to block source reuse, and other
  incoming leaves cannot steal an id already claimed by a planned match.
- When one raw source object occurs more than once in committed definitions,
  only its first history record participates in the source tier. If that first
  record is claimed or blocked, later duplicates may still use exact, header or
  fallback matching but cannot source-match the second record.
- Exact snapshots skip both `null` and `undefined`, so those values compare as
  omitted. Every non-null object, array and function on a given key shares one
  non-primitive presence sentinel regardless of reference or contents, while
  remaining distinct from omission, nullish values and primitives. SameValueZero
  primitive comparison from §84 is unchanged.
- Round77 persistent coverage adds twenty-seven identity tests and three
  browser tests covering twenty-one dual-end scenarios. Replayed review probes
  report 0/33 differences in probe 5, 0/9 in probe 6, 0/23 in probe 2 and 0/20
  in probe 3. Probe 1 retains only the carried `A8` group-key insertion order
  and `A12` numeric fallback differences; probe 4 retains only the fieldless
  numeric fallback and resulting auto-group numbering difference.

## 86. Round-78 history eligibility, header values and frozen coercion

- Exact, header and per-field fallback matching require both the committed
  current `field` and the preserved allocation `base` to equal the incoming
  field, in addition to the existing explicit-colId eligibility. A source
  column whose field changed can still be reused by the source tier, but a
  later fresh leaf for the new field cannot inherit the old base through a
  non-source tier.
- A suffixed source can cross ordinary id reservation when its own incoming
  field equals that exact id, such as `name_1` or `c1_1`; earlier claims and
  already-used ids still take precedence. Successful reuse continues to carry
  the original base, so this temporary field/id equality does not promote a
  suffixed history record to an unsuffixed one.
- Exact header comparison treats `null` and omitted/`undefined` as equal. The
  header tier accepts every non-null, non-empty header value, not only strings:
  numbers, booleans and shared object references compare by strict identity.
  Empty string remains ineligible for header-tier matching.
- Identity normalization explicitly retains the effective/inherited `field`
  and source instead of spreading only own enumerable properties. Snapshot
  preservation also coerces `colId` and `groupId` immediately, freezing their
  string results for later read-only public projections even if an object's
  `toString()` subsequently changes.
- Group reuse classification uses normalized leaf identity, so `colId: null`
  is omitted just like `undefined` and does not mark a fresh replacement leaf
  as explicitly identified.
- Round78 persistent coverage adds fourteen identity/projection tests and four
  browser tests covering eight dual-end scenarios, including synchronous Find
  after a prototype-inherited field. Replayed review probes 1 and 5 report 0/14
  and 0/6 differences. Probes 2–4 retain only the carried prototype-field
  cell-value/Find visibility distinction and invalid numeric `field` throw
  difference.

## 87. Round-79 immutable option views and normalized identities

- Find and subsequent grid rendering now retain a frozen projection of
  `columnDefs` from initialization and from each explicit defined-definition
  commit. Row-data, Find and unrelated option commits reuse that projection
  instead of rereading mutable raw definitions. Public option reads still
  return the raw option map, and `columnDefs: null` keeps the existing removal
  and retention semantics.
- Column identity is shared across the main compat entry and the column-menu
  subentry through a process-wide internal `WeakMap`. This prevents separately
  bundled modules from losing normalized `colId`, `groupId`, inherited `field`
  and source metadata at their boundary.
- Auto-group reuse reads preserved normalized identity rather than own
  properties of a frozen clone. Find construction and ordinary cell value
  access prefer the effective own field and fall back to that identity, so
  prototype-inherited fields retain their previous behavior through
  snapshotting without making default-column fields part of column identity.
- Exact/header leaf matching and group-header overlap use SameValueZero, so
  `NaN` headers can reuse their prior column or group while `+0` and `-0`
  remain equivalent.
- Persistent coverage adds six identity/projection unit tests and three browser
  tests for mutable definitions, inherited fields, `NaN` group headers and
  chooser-driven Find updates. Replayed round79 probes report 0/17, 0/10 and
  0/7 target differences for probes 1, 2 and 4. Probe 3 differs only in the
  menu affordance's visible text and probe 5 only in carried group display
  order; their ids, state, visibility and Find behavior agree.

## 88. Round-80 default rebuilds and special group headers

- Option commits retain the last explicitly defined raw `columnDefs` value.
  `defaultColDef` and `defaultColGroupDef` commits resnapshot that raw value,
  rereading in-place property mutations and stateful id coercion; row-data,
  Find, context and unrelated commits retain the frozen view from §87.
  Nullish `columnDefs` updates still leave the active raw value available for
  a later default rebuild, and a failed model preparation rolls back both the
  option maps and this raw reference.
- Automatic-group exact matching uses the per-commit lineage/occurrence key
  directly. The same-header pass separately compares retained live headers
  with SameValueZero instead of serializing a header/key pair. `NaN`,
  `Infinity`, distinct symbols, equal-shaped distinct objects and `1n`
  therefore neither collapse into one JSON key nor make `BigInt` throw.
- Definition snapshotting uses an active-ancestor guard rather than a
  permanent visited memo. Shared leaf or group objects appearing in sibling
  positions are cloned and coerced independently, while a true ancestor
  cycle still resolves to the active clone. Group ids undergo two depth-first
  pre-order coercion passes, matching the reference leaf-matching and
  tree-building phases; the second pass supplies the public normalized id.
  Leaf `colId` coercion remains single-pass. The first-pass string result is
  consumed by the traversal bookkeeping so production minification cannot
  remove the observable user `toString()` call.
- Round80 persistent coverage adds nine unit cases across the new round80
  identity suite and the controller rollback/rebuild tests, plus six
  dual-browser tests for special headers, shared DAG coercion and a real
  chooser hide driven by a mutated id/width default rebuild. Replayed probes
  1–4 have no target differences except O6's carried numeric fallback id and
  D8's chooser glyph text. GH5 is a separate invalid circular-header
  robustness residual: the reference throws `RangeError` from recursive
  inspection while OpenGrid handles the object without JSON serialization.
  The cross-entry isolation probe still passes.

## 89. Round-81 default reactions and previous-group coercion

- An explicit `defaultColDef: undefined` or `defaultColGroupDef: undefined`
  when the previous raw option was also `undefined` is not a model reaction.
  It leaves the frozen column view and row-model commit notification untouched.
  `undefined -> null`, `null -> null`, same-reference object values and
  `object -> undefined` remain rebuilding reactions.
- Raw option state is installed before definition snapshotting. If id coercion
  throws during that snapshot, the new raw `columnDefs` remains available to a
  later default rebuild while the previous rendered/find view stays installed.
  Exceptions from subsequent row-id resolution or model preparation retain the
  existing rollback of options, view and active raw definitions.
- Group/leaf coercion first follows one mixed depth-first pre-order. The
  group-only pass then runs after that traversal. Immediately after the first
  explicit incoming group's second coercion, the previous view's raw groups
  are read in pre-order; the remaining new groups finish their second pass.
  Only the id property appropriate to the node kind is coerced: groups read
  `groupId` and leaves read `colId`, so throwing stray properties of the other
  kind are inert.
- The generated runtime manifest now stores active API names once and derives
  `gridApiKnown` by concatenating and sorting the inactive names. Its exported
  sorted known-API payload is unchanged, while the compat entry stays within
  the 10 kB gzip budget.
- Round81 adds four identity/coercion unit cases, two controller reaction and
  exception-boundary cases, and two dual-browser tests for no-op defaults and
  production coercion order. Final review-probe replay is 2/9 differences for
  probe 1 (the carried throwing `getRowId` rollback and invalid option
  arguments), and 0/9, 0/8, 0/4 and 0/2 for probes 2–5; multi-grid and
  destroy/recreate isolation remains clean. Continuous default/raw/future-id
  and nested old-group probes also match the reference logs and ids.

## 90. Round-82 failed-batch containment and reentrant context

- When definition snapshotting throws during a mixed option batch, the raw
  option map keeps every incoming value but the frozen view keeps the previous
  row containers as well as the previous column definitions. A later unrelated
  commit therefore cannot promote uncommitted `rowData`, pinned-top or
  pinned-bottom values from that raw map into the rendered/Find model. On a
  successful commit, a row container named in the current valid model keys
  still comes from that batch's raw map; snapshot failure exits before the
  new view is installed.
- Snapshotting finishes before the outgoing option object is copied into the
  next frozen view. If an id `toString()` reentrantly commits another option,
  notably `context`, the outer commit starts its view projection from the
  latest raw map rather than overwriting the inner value with its stale batch.
  Find's context callback reads the live raw option map for the same reason.
- Previous-group coercion is lazy across the incoming group pre-order. An
  automatic group does not trigger the old-group read; the first incoming group
  with an explicit/non-`undefined` `groupId` does, and triggers it only once.
  Old raw groups are always read in group context, even if their `children`
  property was removed between commits, so a stray leaf `colId` is not coerced.
- Round82 adds two controller cases and three identity/coercion cases plus
  three dual-browser regressions for failed mixed batches, reentrant context
  and automatic groups before the first explicit group. Final review-probe
  replay reports 0/8, 0/12 and 0/6 differences for probes 1–3; probe 4's
  Chooser/Find/manifest checks remain equivalent. The compat entry is 9998 B
  gzip and core remains 44924 B under the unchanged budgets.

## 91. Round-83 failed Find reactions and definition supersession

- A definition-snapshot error retains the incoming raw option map, but the
  frozen view keeps every uncommitted model key: row containers,
  `defaultColDef` and `defaultColGroupDef`. Later context, row-data and Find
  commits therefore promote only defaults that belonged to a successful
  model reaction. Find search/options from the failed batch still reach the
  engine, and search-change detection compares against the previous frozen
  view so repeating the same value is not swallowed by the polluted raw map.
- After snapshotting, a changed `currentView.columnDefs` means a reentrant
  definition commit completed. The outer projection keeps that inner view,
  drops its own column/default model keys and suppresses the corresponding
  Find/menu rebuild; outer row-container keys remain eligible for the normal
  row-model commit path.
- Manifest generation emits an empty array directly for an empty active or
  inactive name list while retaining the sorted known-API union. Row-id
  validation walks only the supplied model keys in one pass and preserves the
  existing empty-container, invalid-callback and pinned-side behavior.
- Throw-time recovery of an old group tree remains a narrow residual. The
  reference re-coerces previous group/leaf ids and can apply the failed
  batch's new group/leaf defaults to that recovered tree; OpenGrid retains
  the frozen previous tree. Thus MB2's new group header is absent and PG10/
  PG11/D5 retain their old id counters while subsequent coercion order still
  matches. RE7 also retains the carried P6 rollback difference for a
  reentrant context followed by an outer `getRowId` failure.
- Round83 adds four controller cases and three dual-browser regressions.
  Review-probe replay is 1/6 for probe 1 (MB2 only), 1/7 for probe 2 (RE7
  only), 2/11 for probe 3 (PG10/PG11 counter offsets only), 1/5 for probe 5
  (D5 only), with probe 4's three browser flows and ten manifest checks all
  matching. The compat entry is 9999 B gzip under the unchanged 10000 B budget.

## 92. Round-84 raw search comparison and live row-model ownership

- Search-change detection compares the normalized incoming raw value with the
  previous raw value instead of the previous frozen view. A failed definition
  snapshot can therefore commit a new search to Find without making a later
  clear, revert or restore look unchanged; repeating the committed value after
  `findNext()` preserves the active match and emits no redundant event.
- A valid `columnDefs` reaction takes an absent `defaultColDef` or
  `defaultColGroupDef` from live raw options. This promotes a default from a
  failed mixed batch on the next valid column commit and preserves an outer
  default when an inner column definition commit supersedes the outer
  projection. Row containers absent from the current reaction still restore
  their frozen-view counterparts, so failed rows do not leak through a later
  column-only commit.
- Row-id resolution reads the current raw option map and a live context getter
  after snapshotting. Reentrant row-data, callback and context replacements are
  consequently visible, and a superseded outer row container cannot throw and
  roll back a successful inner row commit. Validation always visits
  `pinnedTopRowData -> pinnedBottomRowData -> rowData`, independent of the
  input object's key order; the controller's row-model commit key order is
  unchanged.
- Round84 adds eight controller cases and five dual-browser regressions.
  Review-probe replay is 2/8 for probe 1 (F1/F2 only: the reference emits one
  extra duplicate `findChanged` after the failed batch), 5/11 for probe 2
  (R1/R2/R3/R11 have extra OpenGrid render/getRowId calls and R8 has two extra
  reference Find events; final state, rows, context and totals match), 0/6 for
  probe 3, 0/2 for probe 5, and 0/5 browser diffs plus all 11 manifest checks
  for probe 4. R11 repeatedly writes the same context from every observed
  `getRowId` render call, so its unbounded call log is not a comparable
  validation-order trace.
- The getRowId parameter object's own-key order remains a minor difference:
  OpenGrid emits `data, level, rowPinned, parentKeys, api, context` versus the
  reference `data, parentKeys, level, rowPinned, api, context`. `parentKeys`
  remains present. MB2, RE7, PG10/PG11 and D5 retain the carried throw-time
  old-group recovery and reentrant-context rollback residuals from round83.
- The compat entry is 9996 B gzip and core remains 44924 B under the unchanged
  size budgets.

## 93. Round-85 reentrant row validation and default ownership

- A failed definition snapshot followed by reentrant Find search/options work
  now rolls the catch notification onto the current live raw map instead of
  the stale outer map. The inner search value, Find options, active match and
  later clear/retry behavior survive the outer error.
- Leaf and group default ownership differs after an undefined `columnDefs`
  commit. `defaultColDef` is promoted from live raw options only when this
  batch has a defined column-definition value; `defaultColGroupDef` is still
  promoted after `columnDefs: undefined`. `null` is deleted from normalized raw
  options before this decision, and explicit default keys in the same batch
  retain their ordinary model reaction.
- Row-id validation reads live raw options at each container boundary and
  rereads `getRowId` plus `context` before every row. A replacement callback is
  used by later rows, removing `getRowId` stops validation, and a non-function
  value still throws the established message. After validation, Find model
  construction, preparation and the row-model commit seam read the current
  view, so an inner row-data or column-definition commit is not overwritten by
  the outer pre-reentry projection.
- In-place array append during `getRowId` remains a narrow residual: the
  reference visits the initial array length while OpenGrid's iterator also
  visits appended rows. An initial-length indexed loop was measured at +44 B
  gzip and was reverted under the fixed budget. V8 also retains the carried
  inner throwing-batch/raw-defs recovery boundary; MB2, RE7, PG10/PG11 and D5
  are unchanged.
- Round85 adds seven controller cases, two row-id cases and six dual-browser
  regressions. Full Vitest passes 164 files / 1539 tests. Review-probe replay is
  0/11 for search/defaults, 1/10 for reentrant validation (V8 only), 1/6 for
  synchronous/edge behavior (E3 only), 0/5 for chooser/state flows and 10/10
  for real-ledger/runtime manifest checks.
- The compat entry is 9999 B gzip and core remains 44924 B under the unchanged
  budgets. The controller's four private snapshot/liveness fields use short
  internal names to preserve this headroom; public option and API names are
  unchanged.

## 94. Round-86 promoted group projections and reentrant rollback ownership

- A promoted `defaultColGroupDef` after `columnDefs: undefined | null` now
  refreshes the committed definition projection used by `getColumnDefs()`,
  `getColumnDef()` and the chooser. This path does not call `store.sync`, so a
  user-hidden leaf stays hidden while its group header and chooser tree update.
- Row-id validation no longer publishes an unverified outer view before an
  inner commit can run. If validation replaces the view reentrantly, outer
  model values are merged only where the inner view still matches the prior
  model value; independently changed inner keys win. The outer catch restores
  its snapshots only while the live raw map and view still belong to that
  invocation, so a successful inner column/row commit survives a later outer
  validation throw, including its Find state and rendered rows.
- `getGridOption()` maps only `null` to `undefined`; internal raw options keep
  the null needed by later row-id validation, and `0`, `''` and `false` remain
  visible.
- Round86 adds nine controller cases and five dual-browser tests, and extends
  the column-feature suite with reactive-hidden coverage. Focused Find,
  column-feature and row-id verification passes 18 files / 234 tests; full
  Vitest passes 165 files / 1549 tests.
- Unchanged review probes now differ only at the two MB2 throw-time group
  header cases in the defaults matrix. Live validation has the three known
  reference-side same-container replacement cases plus L8's stale `InitRow8`
  text; raw/API/state ids, the inner header and row, Find totals and the absence
  of a second uncaught rendering error match. Chooser flows, null reads,
  reactive hiding and all eight manifest checks match.
- Core remains 44924 B and compat is 9991 B gzip under the unchanged limits.
  Additional internal controller parameter names are shortened for gzip
  headroom; public API and grid-option names are unchanged. E3, V8, MB2, RE7,
  PG10/PG11, D5 and the other carried residuals remain as documented above.

## 95. Round-87 raw ownership, unpublished candidates and group-default latching

- Reentrant outer commits now distinguish raw ownership from view identity for
  row containers, `defaultColDef` and `defaultColGroupDef`. An inner commit that
  deliberately restores `undefined`, `null` or the initial reference therefore
  wins over the stale outer candidate. `columnDefs` keeps its separate
  view-identity rule so an inner `columnDefs: undefined` no-op still permits the
  outer definitions to apply.
- The outer candidate view is no longer mutated or published before model
  construction and `FindEngine.prepare` finish. Successful preparation merges
  any newer inner view once more; failures preserve the inner raw options,
  rendered view and Find state. A plain non-reentrant `getFindText` failure
  retains the committed raw `rowData` while the previous DOM and Find model stay
  active, matching the reference.
- Inner column replacement removes `columnDefs` from the outer commit keys, so
  the column feature does not run a second `store.sync` and undo a reactive
  `setColumnsVisible` hide. The commit seam still receives the outer raw batch;
  this preserves round86's retained-undefined projection of outer definitions.
- Initial and committed group defaults are snapshotted, isolating the rendered
  view from later same-reference caller mutations. A group-default promotion
  latch survives unrelated successful row-only commits and is consumed only by
  a later column/group-default commit. Thus a mutation left by a failed batch is
  picked up by retained-undefined `columnDefs`, while an uncommitted mutation
  alone does not change the rendered header.
- Round87 adds eight controller cases and three dual-browser tests. Focused
  Find, options, column-feature and API verification passes 38 files / 472
  tests; full Vitest passes 166 files / 1557 tests and the complete two-sided
  Playwright battery passes 630/630 with three workers.
- Final unchanged AGY probes match 0/11 reentrant-merge diffs and 0/4
  chooser/manifest browser diffs with all five manifest checks true. The
  defaults/null probe has only the N2 reference-side internal crash after a
  throwing null-`getRowId` batch followed by recovery. The added main edge probe
  matches 0/2; its `getFindText` column-reentry branch did not actually perform
  the intended inner column commit, so that narrower commit-key path remains
  unaudited by a strong scenario.
- `verify:quick` passes 7/7 and `verify:matrix` passes the isolated pack and
  React 17/18/19 typecheck matrix. Parity remains 1034 total / 101 active / 933
  mapped-pending with zero dirty ledgers and no census drift; `generate:llms
  --check` passes. Core is 44924 B and compat 9996 B gzip under unchanged limits.
  Internal Find engine methods and fields use short names for headroom; public
  GridApi methods, events and option names are unchanged. N2, standalone React
  prop-driven rerenders, E3, V8, MB2, RE7, PG10/PG11, D5 and the other carried
  residuals remain as documented above.

## 96. Round-88 Find refresh epochs and post-count ownership

- An outer Find preparation/counting frame records its refresh epoch. Its
  exception path restores the previous search, options and model only when no
  newer inner refresh advanced the epoch. A successful reentrant search,
  case-sensitivity or row-data commit therefore remains live after the outer
  callback throws, including across later `findRefresh()` calls.
- After `FindEngine.prepare` returns, the controller repeats commit-key
  ownership filtering against the view immediately before that phase. If an
  inner column commit superseded the outer one, `columnDefs` no longer reaches
  the column feature's second `store.sync`, so a reactive hide is not undone.
  Outer row containers that are still owned are merged onto the inner columns
  and a model-only synchronous Find commit rebuilds their matches immediately.
- The group-default promotion latch is set only when definition snapshotting
  fails. A later `getRowId` or model-preparation exception rolls back raw
  options, view and raw definitions without leaving a latch that could leak an
  uncommitted same-reference group-default mutation through retained
  `columnDefs: undefined`.
- Raw/search-option rollback now ends at the preparation boundary. A
  `getFindText` exception during the commit/counting phase retains raw
  `findSearchValue` and `findOptions`; the engine's last counted search and
  options still roll back unless a newer inner refresh owns them. Tests that
  retry a rejected raw search must first change the raw value, because rewriting
  the same value does not start another v37 search reaction.
- Round88 adds eight controller cases and five dual-browser tests. Focused
  Find/options/column-feature verification passes 38 files / 461 tests; full
  Vitest passes 167 files / 1565 tests and the complete two-sided Playwright
  battery passes 635/635 with three workers. `verify:quick` passes 7/7 and
  `verify:matrix` passes isolated npm-pack plus React 17/18/19 and TypeScript
  4.9/5.9 resolution checks. Core is 44924 B and compat 9995 B gzip under the
  unchanged limits.
- Final unchanged AGY probe replay matches P1/P3/P4/P5/P7/P8/P9/P10 and
  E1/E3, G1, C1/C2, with all manifest checks true. Remaining probe diffs are the
  carried P2/M3 stale initial row text, P6/E2 throw-time publication boundary,
  and G2/G3 failed-group-default recovery behavior. P11 still aborts in the
  reference when its deliberately throwing `findRefresh()` escapes evaluate.
- Internal Find commit flags and the controller's live-view getter use short
  names solely for the unchanged 10 kB compat budget; public GridApi methods,
  option names and events are unchanged. Standalone React prop-driven rerenders,
  N2, E3, V8, MB2, RE7, PG10/PG11, D5 and the other carried residuals remain as
  documented above.

## 97. Product-browser header locators, resize keys and export ids

- Sortable header labels remain the non-button `span.og-sort` content described
  in §41; the focusable `role="columnheader"` owns keyboard sorting. Product
  browser tests now click that content through the public `data-og-col-id`
  header instead of looking for a nested button. This preserves the Worker,
  stale-view, paste/undo and spreadsheet timing scenarios without changing the
  v37 header interaction contract.
- The resize separator's `aria-valuenow` is the column width. Its ArrowLeft and
  ArrowRight keys therefore subtract or add 8 directly, including for a
  right-pinned column. Pointer dragging still mirrors horizontal delta for that
  pin, and the header-focused Alt+Arrow resize path keeps its separate v37
  direction behavior.
- TanStack table column ids retain the internal `og-table-column:` prefix so
  empty and duplicate-safe public ids work in definitions, pinning and sizing.
  Pro export snapshots map table leaf ids back through `toPublicColumnId`
  before looking up the public column schema. CSV/XLSX and source capture thus
  retain the visible business columns instead of producing an empty schema
  list; the unpinned fallback path already used public ids.
- The nine affected product-browser files pass 46/46 in one worker. The full
  `verify:m7` gate then passes: 167 Vitest files / 1565 tests, 139/139 product
  browser tests, isolated pack/type matrices, compat-dist smoke, parity ledger,
  wire conformance and 635/635 differential browser tests. Core is 44934 B and
  compat remains 9995 B gzip under the unchanged limits.

## 98. Round-89 nested failure and repeated model-merge ownership

- The controller's post-`FindEngine.prepare` merge now follows every reentrant
  `engine.r` pass rather than handling one second rebuild. Each pass snapshots
  the newest live view and refresh epoch, filters the remaining commit keys,
  merges only those keys and rebuilds the model. The final published candidate
  therefore cannot overwrite newer inner columns, rows or pinned containers
  after another nested commit.
- Column ownership stays anchored to the view at the outer entry. Merging only
  surviving commit keys is essential: an unrelated nested pinned-row commit
  must not make the superseded outer `columnDefs` look newly owned and copy it
  back. When nested `getFindText` replaces the columns, the surviving outer
  commit is reduced to row-model keys, preventing the column feature's second
  `store.sync` from reapplying outer `defaultColDef` and undoing inner hide
  state.
- Search/options rollback in `FindEngine.commit` is limited to the outermost
  failed notification-queue run with no newer refresh epoch. A separate
  successful-commit generation governs model restoration: every swapped frame
  restores its previous model if no frame committed, even when the inner
  refresh also fails, while a successful inner commit retains its newer model.
  The queue exposes only its existing hold depth for this boundary; its
  notification version still advances on flush, not on nested `bump()`.
- Empty and non-empty Find refreshes now share container construction and
  commit. Fresh top/center/bottom container states are assigned together, and
  destroy uses the same empty-state assignment. The unused compat `isMissing`
  re-export was removed after the shared path made it dead code.
- Five controller regressions cover failed-inner-search retry, unpublished
  outer row identity, second-rebuild reentry, row-id plus find-text ownership,
  and hidden-column/default sync. Unmodified AGY probe1 T1–T8 and probe4
  T1/T7b/T8b/G2b/C2 match the reference, including real-click Chooser
  `hidden/find = true/0` before and `false/1` after activation. Probe2 B1/B4/G2
  remain the documented failed-search, throw-time publication and raw-defs
  residuals.
- Full `verify:m7` passes: 168 Vitest files / 1570 tests, 139/139 product
  browser tests, 635/635 differential browser tests, isolated npm-pack and
  React/TypeScript/resolution matrices, lint, coverage, size, dependency,
  dead-code, compat-dist, parity and wire gates. Parity remains 1034 total /
  101 active / 933 mapped-pending with 0 dirty ledgers and 0 errors. Final gzip
  sizes are core 44952/45000 B and compat 9979/10000 B; `find-engine.ts` is
  308 lines and `find-controller.ts` 303.

## 99. Round-90 pre-commit narrowing and model-identity rollback

- Commit-key narrowing is shared by the `getRowId` preparation reentry and all
  post-`engine.r` passes. Every surviving key must still be owned by the outer
  raw batch; when the inner commit replaced `columnDefs`, only row-model keys
  survive. This closes the same outer `defaultColDef/defaultColGroupDef` second
  `store.sync` path before model building and prevents a superseded outer
  `rowData` key from causing another model-only rebuild or column commit.
- Model rollback now compares the installed model identity rather than the
  number of successful refreshes. An inner search-only or empty-search commit
  advances the refresh generation without replacing the model, so the outer
  failed row-model frame still restores its previous model. When that inner
  refresh did commit, one fresh count over the restored model rebuilds
  containers, totals and active-match identity immediately. A successful inner
  model swap has a different installed identity and remains owned by the
  inner commit.
- Three new controller tests cover pre-build default-key filtering, restored
  row identity and zero active matches after search-only inner success, and
  suppression of an extra rebuild after inner row/column replacement. All Find
  tests pass 20 files / 228 tests.
- Unmodified AGY round90 probes match R1/R2/R3/R5/R4b and real-click C1/C2.
  R1/R2 keep the inner leaf hidden and Find at zero; C1 toggles from
  `hidden=true, find=0` to `hidden=false, find=1` while preserving pin/sort.
  R4b reports two inner column `getFindText` calls on both sides. G1b is stable
  at zero synchronously and after React rebind instead of flipping from
  unpublished outer rows to the initial model; REF's nonzero count remains the
  documented P6/E2 throw-time publication boundary.
- Full `verify:m7` passes: 169 Vitest files / 1573 tests, 139/139 product
  browser tests, 635/635 differential browser tests, isolated pack and
  React/TypeScript/resolution matrices, lint, size, dependency, dead-code,
  compat-dist, parity and wire gates. Parity remains 1034 total / 101 active /
  933 mapped-pending with 0 dirty ledgers and 0 errors. Final gzip sizes are
  core 44952/45000 B and compat 9999/10000 B; `find-controller.ts` is 305
  lines and `find-engine.ts` 311.

## 100. Round-91 committed notifications, successful epochs and empty containers

- `NotifyQueue.run` keeps its default contract of clearing parked work when
  the outermost frame throws. Its optional keep mode releases work already
  parked by a committed inner refresh during exception unwinding, then flushes
  after the hold is released. A flush failure is swallowed so the original
  outer exception survives; the queue remains usable afterward. `FindEngine.r`
  uses this mode because every parked notification belongs to completed state
  writes, not to the abandoned outer count.
- Refresh epochs now distinguish started generations from the last
  successfully committed generation. `e` still increments at every start,
  including a failed inner refresh, while `l` records the start epoch of the
  newest successful commit. An outer count is abandoned only when a newer
  successful commit exists (`l > epoch`); a caught failed inner refresh no
  longer suppresses the valid outer search or row-model result.
- When the outer frame did install its own model and then fails, it restores
  the previous model only if no newer model replaced it. If an inner search
  commit advanced `l`, one compensating refresh rebuilds the restored model.
  That refresh's exception can no longer mask the original error. If no newer
  successful reentry occurred and compensation still fails, unpublished outer
  containers, active match and total are cleared; a newer successful reentry
  owns its state and is not cleared.
- React rebinding no longer treats distinct zero-row containers as model
  replacements. The controller and React host can carry separate empty-array
  identities, so the previous reference comparison emitted a second
  `findChanged` and rebuilt matches after an otherwise committed inner row
  update. `isSameFindModel` now accepts identical references or two empty
  top/center/bottom containers; any non-empty identity replacement still
  rebinds, and API-forced swaps bypass this comparison.
- Four controller regressions cover an outer search after a caught failed
  inner refresh, successful inner row publication followed by an outer throw,
  restored-model compensation after an inner search, and preservation of the
  original exception with stale-match clearing when compensation throws.
  Two queue tests cover kept flush delivery and original-error preservation;
  one model test covers distinct empty containers. All Find plus related core
  tests pass **24 files / 267 tests**.
- Unmodified AGY probes confirm E1b MATCH including raw search, one event and
  one mark. N1 keeps the inner raw rows/DOM, total 2, two marks and exactly one
  event; the React duplicate is gone. N2 clears total, active state and stale
  marks. C1 rethrows `outerBoomC1` and leaves no unpublished outer total or
  active match. Probe2 K2/K3/K4/CH1 and M3 MATCH, including real-click Chooser
  hide/show with Find `0 -> 1`; M1/M2/C2/E1/E2/N3 and K1b retain the previously
  characterized REF throw-time publication, stale-row, active-identity or
  undefined-row coercion differences rather than being imitated. E1c also has
  one event and total 1 on OpenGrid while REF reports zero marks, and N1b emits
  one OpenGrid event versus REF's two.
- Probe2's browser scenarios complete, but its trailing manifest self-check
  calls `buildManifest()` without the required ledger argument and exits 1.
  This is a probe harness error after the scenarios; the real manifest and
  generated-file drift gates remain in `verify:m7`.
- Focused ESLint and `git diff --check` pass. Final focused gzip sizes are
  core **44991/45000 B** and compat **10000/10000 B**; `find-engine.ts` is 313
  lines, `find-controller-round91.test.ts` 169 and `notify-queue.test.ts` 313.
- Full `verify:m7` passes: 170 Vitest files / 1580 tests, 139/139 product
  browser tests and 635/635 differential tests, plus TypeScript/build, ESLint,
  both size budgets, dependency DAG, dead-code, isolated npm-pack matrix,
  compat-dist smoke and wire/vendor provenance. Parity remains 1034 total /
  101 active / 933 mapped-pending with zero dirty ledgers and zero errors.

## 101. Round-93 displayed Find order and stable row identity

- Find columns now follow the live displayed column order returned by
  `getAllDisplayedColumns()`, which is the concatenation of left-pinned,
  center and right-pinned visible leaves. Definition-hidden and store-hidden
  leaves are omitted only after column-id allocation, so revealing a column
  keeps its previously allocated public id. Before the column feature is
  installed, an empty displayed list preserves definition order.
- Every column-store notification triggers a Find model rebuild, followed by
  an explicit post-install rebuild for the initial empty displayed list.
  Width, sort and other notifications that leave the column ids and row
  containers unchanged short-circuit through model identity comparison; pin,
  move, visibility, apply-state and reset changes therefore reorder or rebuild
  matches without changing the public Find API. The React model memo also
  depends on the menu-store version for prop-driven updates.
- When a function `getRowId` is configured, active-match restoration falls
  back to stable row identity only after object-reference lookup misses. The
  replacement must be in the same top, center or bottom container. The active
  node now carries the replacement object and its current row index, while
  `numOverall` is recomputed across all preceding rows and columns. Retention
  still requires the active column to retain at least `numInMatch` occurrences;
  shrinking a two-match cell to one clears the active match.
- The resolver receives the explicit pinned side and the model build's
  `context`. Without an upstream `getRowId`, fresh row-object literals keep the
  previous reference-only invalidation behavior. Exceptions thrown while
  resolving old or candidate row ids follow the existing engine rollback and
  original-error paths rather than being swallowed.
- Six round93 controller/model regressions cover pin/move ordering with an
  initially empty displayed list, same-id center replacement and reorder with
  multi-column overall counts, top and bottom pinned replacement, reference
  only invalidation, and throwing row-id resolution. A separate model case
  covers definition-hidden leaves and their restoration. Focused Find,
  navigation and column-state verification passes 24 files / 263 tests.
- Unmodified AGY probes replay FN2/FN2b, FN3b, FN4, FN5 and FN6 in agreement
  with REF, including fresh center/top objects, reorder, shrink-to-one and
  visibility transitions. A main-session dual-end probe also matches displayed
  and Find order for right pin, `applyColumnState`, unhide and reset, with no
  page errors. FN3's reported OpenGrid `activeMarkCount: 0` is a probe selector
  miss: the actual `.og-find-active-match` count is 1 before and after fresh
  row replacement and after the next match.
- FN1 client-side row sorting remains the documented Core architectural
  boundary from §100. Standalone prop-driven React rerenders and the other
  carried throw-time, stale-row and publication residuals also remain
  unchanged. Internal Find model/controller member names were shortened only
  to hold the fixed gzip budgets; public GridApi methods, option names and
  Find event fields are unchanged.
- Full `verify:m7` passes: **171 Vitest files / 1587 tests**, 139/139 product
  browser tests and 635/635 differential tests, plus TypeScript/build, ESLint,
  coverage, both size budgets, dependency DAG, dead-code, isolated npm-pack
  and React/TypeScript/resolution matrices, compat-dist smoke, parity and
  wire/vendor provenance. Final gzip sizes are core **44974/45000 B** and
  compat **9993/10000 B**. `find-engine.ts` is 323 lines,
  `find-controller.ts` 303 and `find-controller-round93.test.ts` 168. Parity
  remains 1034 total / 101 active / 933 mapped-pending with zero dirty ledgers
  and zero errors.

## 102. Round-94 live definition visibility and row-id coercion

- Find's visibility predicate now gives the live column-store boolean priority
  over static `def.hide`. Before the menu store exists, an undefined predicate
  falls back to the definition value. Consequently a leaf initially hidden by
  its own `hide: true` or by inherited `defaultColDef.hide` can rejoin Find after
  `setColumnsVisible`, `applyColumnState`, `resetColumnState` or a Chooser click;
  its allocated id and displayed rank remain unchanged.
- `isPinning()` checks for an actually pinned visible column instead of treating
  the omitted side filter as true for every visible ref. `isPinningLeft()` and
  `isPinningRight()` retain their side-specific behavior, and hiding the last
  pinned leaf makes the aggregate and corresponding side queries false.
- Stable active-match restoration compares upstream row ids as strings, so a
  numeric id and its string representation identify the same replacement in
  either direction. Center-row restoration passes `rowPinned: undefined` to the
  upstream callback rather than internal `null`; top and bottom continue to
  pass their explicit side. Public match nodes still use `rowPinned: null` for
  center rows.
- Two model cases cover direct and default-hidden definitions with a live
  store predicate, one store case covers aggregate/side pinning and hidden
  pins, and two controller cases cover number-to-string and string-to-number
  replacement plus center callback params. Focused regression verification
  passes **5 files / 94 tests**, and ESLint passes on every changed file.
- Unmodified AGY probes now match D1, D4 and the real-click D1b Chooser path:
  revealed columns immediately gain Find totals and marks. U1 reports false for
  all three pinning queries before pins and the expected values after pin/hide.
  S1b retains the active match in both id-type directions and reports undefined
  for center `rowPinned`. Remaining probe DIFF lines are the previously carried
  extra `getRowId` call counts, virtual-column ordering, context-sensitive id
  cache and reentrant/throw-time publication behavior, not these fixes.
- Focused build and size checks pass at core **44974/45000 B** and compat
  **9999/10000 B**. `find-controller-round93.test.ts` is 188 lines,
  `find-model.test.ts` 208 and `column-state-store.test.ts` 329.
- Full `verify:m7` passes: **171 Vitest files / 1592 tests**, 139/139 product
  browser tests and 635/635 differential tests, plus TypeScript/build, ESLint,
  coverage, both size budgets, dependency DAG, dead-code, isolated npm-pack
  and compatibility matrices, compat-dist smoke, parity and wire provenance.
  Parity remains 1034 total / 101 active / 933 mapped-pending with zero dirty
  ledgers and zero errors.

## 103. Round-95 computed Find text and fixed-budget cleanup

- `makeLeaf` now evaluates a function `valueGetter` before reading the raw
  row field. Its params use the same v37 shape as normal cell rendering:
  `data`, `node: null`, effective merged `colDef`, `api` and live `context`.
  The resulting value feeds both matching and `getFindText`; inherited
  `defaultColDef.valueGetter` therefore works without a second inheritance
  implementation. Non-function values retain the raw-field fallback.
- Two model regressions cover computed-only text, divergent raw/rendered
  values, `getFindText.value`, inherited effective colDefs and live context.
  Focused Find and column-value verification passes **27 files / 302 tests**.
- To stay within the unchanged gzip budgets, the internal text accessor and
  row-container fields were shortened to `g`, `top` and `bottom`; public Find
  events, options and column tokens are unchanged. Container counting and
  total accumulation now share one ordered top/center/bottom loop with the
  same callback order and rollback boundary.
- Unmodified AGY probes replay **U1** and **VG2** as MATCH, including total 3,
  computed-only and wrapped values, zero raw-field phantom matches and correct
  rendered-text marks. VG1 matches every total, mark, active-mark, inherited
  context and `getFindText` input assertion. Its remaining `hits` array
  difference is isolated to direct `findGoTo(2, true)` after a top-row active
  match: REF leaves active match 1 at `top:t1`, while OpenGrid selects match 2
  at `center:r1`; a main-session probe confirms this immediate and after
  300 ms, and REF `findNext()` then reaches the center row. This narrow direct
  `findGoTo` behavior is a new carried observation for the next review, not a
  valueGetter text/count failure.
- The invalid `getRowId` returning `undefined`, duplicate ids, simultaneous
  getRowId/rowData replacement and the other round95 invalid-input and
  reference-side notes remain carried as recorded in its review.
- Full `verify:m7` passes: **171 Vitest files / 1594 tests**, 139/139 product
  browser tests and 635/635 differential tests, plus TypeScript/build, ESLint,
  coverage (99.17 statements / 97.21 branches / 98.83 functions / 99.17
  lines), both size budgets, dependency DAG, dead-code, isolated npm-pack and
  compatibility matrices, compat-dist smoke, parity and wire provenance.
  Final gzip sizes are core **44963/45000 B** and compat **10000/10000 B**.
  `find-engine.ts` is 325 lines and `find-model.test.ts` 250. Parity remains
  1034 total / 101 active / 933 mapped-pending with zero dirty ledgers and
  zero errors.

## 104. Round-96 bare cell display strings

- `FindCellRenderer` now converts every stringifiable original value before
  checking Find activity, node resolution or cell membership. Inactive and
  unmatched cells therefore return the same display string used by the
  highlighting path; matching cells retain their original-cased marks. React
  elements, arrays, functions, symbols and nullish values remain opaque.
- This fixes two round96 findings from one bare-return branch. Boolean
  `valueGetter` output was swallowed by React while Find was inactive and
  appeared only when matched. `Date` and custom-toString objects reached React
  as children and triggered error #31, unmounting the grid when Find was
  inactive, non-matching or cleared. Raw-field objects use the same path and
  are covered by the browser replay.
- One renderer regression loops over `false`, `true`, `Date` and a custom
  `toString` object in inactive and active-but-unmatched states. Focused Find
  renderer/model/navigation verification passes **4 files / 59 tests**, and
  ESLint plus `git diff --check` pass. `find-cell.tsx` is 90 lines and its test
  180; no gzip growth remained after the control-flow simplification.
- The unmodified round96 probes now match `date`, `customObj`, all object
  valueGetter/raw-field cases, `cv2`, `cv3`, `cv4` and `pageErrors`. A
  main-session computed-only probe matches booleans, dates and custom objects
  through inactive, searched and cleared states. The combined boolean probe
  still differs for raw boolean fields because REF infers its checkbox
  `cellDataType: 'boolean'` and excludes those cells from text Find; that is
  a separate data-type boundary, not this renderer fix.
- Round96 establishes that the round95 direct-`findGoTo(2, true)` top-row
  observation is the upstream v37 indexing defect already described in
  `find-behavior-notes.md` §5, including the illegal bottom `numInMatch: 0`
  variant. Other valid goTo, force, next/previous, refresh and reorder paths
  match. Stable ids, real-click menu/chooser with live Find,
  `moveColumnByIndex`, display names, column-def getters and
  `findGetNumMatches`/`findGetParts` also match in the probed scenarios.
- New carried viewport observation: when `findNext()` selects a matching
  column outside the horizontal viewport, REF scrolls the column into view and
  mounts its marks while OpenGrid currently scrolls only the row index. Totals
  and active-match metadata agree, but offscreen virtualized marks can stay
  unmounted. This needs a dedicated horizontal-navigation investigation; it
  is distinct from the already-carried virtual-column alias ordering.
- Full `verify:m7` passes: **171 Vitest files / 1595 tests**, 139/139 product
  browser tests and 635/635 differential tests, plus TypeScript/build, ESLint,
  coverage (99.17 statements / 97.21 branches / 98.83 functions / 99.17
  lines), both size budgets, dependency DAG (431 modules / 1635
  dependencies), dead-code, isolated npm-pack and compatibility matrices,
  compat-dist smoke, parity and wire provenance. Final gzip sizes remain core
  **44963/45000 B** and compat **10000/10000 B**. Parity remains 1034 total /
  101 active / 933 mapped-pending with zero dirty ledgers and zero errors.

## 105. Round-97 horizontal Find and column reveal

- Active Find navigation now reveals the selected column through the same
  Core viewport geometry used by keyboard/batch cell reveal. The existing
  imperative `scrollToRow` handle accepts `(rowIndex | null, colId?)`: a
  numeric center-row index preserves vertical scrolling, `null` skips it for
  pinned top/bottom rows, and either form reveals a center column. Hidden,
  unknown, pinned and fully visible columns remain no-ops. The post-scroll
  synchronous-destruction guard in FindEngine is unchanged.
- `api.ensureColumnVisible(key)` uses that handle after the existing shared
  field/colId resolution instead of the empty column-store stub. Empty-string
  ids are preserved, and invalid/unresolvable keys reach Core as `undefined`
  without a lookup. This also removes the previous store `ensureVisible` call
  from the compatibility path without changing column events.
- Focused Find/column verification passes **25 files / 283 tests**. The
  navigation regressions assert `(rowIndex, 'a')` for center rows and
  `(null, 'a')` for pinned rows; API tests assert field resolution and the
  empty-id pair. ESLint and `git diff --check` pass. Exact gzip is core
  **44973/45000 B** and compat **9996/10000 B**; binding the existing Find
  event forward directly offsets the added reveal plumbing.
- Unmodified round97 probes `probe1b-horizontal-clean` and
  `probe1c-horizontal-exact` now show OpenGrid revealing `c9`/`c11`, wrapping
  to `c0`, revealing partially clipped `p5`, and handling previous/goTo/force,
  pinned top/bottom, deep center rows, moved columns and direct
  `ensureColumnVisible`. Active metadata and mounted marks agree with the
  supported behavior and both sides report zero page errors. OG offsets are
  16 px larger in these fixtures because viewport/scrollbar geometry differs;
  the target column is fully visible rather than clipped.
- Full `verify:m7` passes: **171 Vitest files / 1595 tests**, 139/139 product
  browser tests and 635/635 differential tests, plus TypeScript/build, ESLint,
  coverage (99.17 statements / 97.22 branches / 98.83 functions / 99.17
  lines), both size budgets, dependency DAG (431 modules / 1635
  dependencies), dead-code, isolated npm-pack and compatibility matrices,
  compat-dist smoke, parity and wire provenance. Parity remains 1034 total /
  101 active / 933 mapped-pending with zero dirty ledgers and zero errors.
  Standalone prop-driven React updates remained unverified at this round;
  round98 probe4 subsequently exercised their mount, update, bridge and
  unmount paths. Raw-boolean inferred `cellDataType` remains a separate
  data-type boundary.

## 106. Round-98 reveal settlement and grouped preference ranks

- Reveal requests now survive both React commit timing and a null imperative
  handle. Core performs immediately and replays the latest target after the
  post-commit layout effect; compat keeps only the latest pre-attach request
  and replays it when the handle arrives. Find, `ensureIndexVisible` and
  `ensureColumnVisible` share that queue. Destroy still clears the handle and
  rejects a late non-null attach.
- Row reveal uses minimal-visibility `revealRowOffset` rather than unconditional
  top alignment, so an already-visible row does not jump. Horizontal reveal uses
  the live scroller `clientWidth` and clamps a wide target at its leading
  offset instead of scrolling past its start. Pinned columns remain no-ops for
  horizontal reveal, while `null` row indexes preserve pinned-row vertical
  position.
- Grouped preferences now inherit the minimum rank of their earliest listed
  descendant. Root ordering is divided into `null`, left and right pin lanes;
  this prevents a short leaf-only preference from moving a center group across
  a pinned slot. Fixed columns retain their authored slots. A first full-gate
  product-browser failure exposed the cross-lane regression; the final gate's
  freshly packed matrix passes the controlled-order case. Direct browser runs
  against `artifacts/matrix` must be preceded by the matrix pack/install step
  because `pnpm build` alone does not update that served installation.
- Regressions cover descendant group ranks, pin lanes, latest-pending queue
  semantics, premount compat replay and a real-Chromium sequence for visible
  row stability, deep rows, wide-column alignment and same-tick
  `rowData` + Find. Unmodified round98 probes also pass the same-tick
  visibility/move/resize/columnDefs, alias, pinned-row, viewport-resize and
  real-click menu/chooser scenarios. Standalone React prop-driven mount,
  updates, menu bridge and unmount complete without page or console errors;
  prop-only `findSearchValue` does not create a standalone FindController and
  is not evidence for the API-controlled Find path.
- Full `verify:m7` passes: **171 Vitest files / 1599 tests**, 139/139 product
  browser tests and 636/636 differential tests, plus TypeScript/build, ESLint,
  coverage (99.17 statements / 97.23 branches / 98.84 functions / 99.17
  lines), both size budgets, dependency DAG (431 modules / 1636
  dependencies), dead-code, isolated npm-pack and compatibility matrices,
  compat-dist smoke, parity and wire provenance. Final gzip sizes are core
  **44997/45000 B** and compat **9998/10000 B**. Parity remains 1034 total /
  101 active / 933 mapped-pending with zero dirty ledgers and zero errors.
- At the end of round98, React 17 legacy mounting and the optional position
  arguments to `ensureIndexVisible(index, position)` /
  `ensureColumnVisible(key, position)` were still unverified; §107 records
  their round99 verification.

## 107. Round-99 positioned reveal and ordered dual-axis replay

- Public row positions `top/middle/bottom` and column positions
  `start/middle/end` are normalized at the compat boundary to `0`, `0.5` and
  `1`; Core receives only numeric coefficients. Omitted, null, `auto` and
  invalid values retain minimal-visibility auto reveal. Explicit row targets
  use `start + (end - viewport - start) * position` before virtual-scale
  conversion, and explicit column targets interpolate between leading and
  trailing offsets. Pinned columns remain no-ops.
- Compat pre-attach reveal queues and Core post-commit replay now retain an
  ordered list of targets rather than one overwritten tuple. Orthogonal row
  and column calls therefore both survive same-tick updates and pre-mount
  calls, including either order and explicit positions. `ensureRow` also
  measures the live scroller height when invoked, avoiding the stale
  short-list render height during same-tick expansion.
- New unit coverage includes position normalization, geometry, ordered
  queues, compat forwarding/replay and direct row-pane focus ordinals. A real
  Chromium spec covers both axes' alignment vocabularies and both same-tick
  call orders. Internal context/layout key compression and equivalent
  focus-control-flow simplification keep the fixed budgets; public API names
  and `og-compat-N` ids are unchanged.
- Full `verify:m7` passes: **173 Vitest files / 1604 tests**, 139/139 product
  browser tests and 637/637 differential tests, plus TypeScript/build, ESLint,
  coverage (99.17 statements / 97.23 branches / 98.84 functions / 99.17
  lines), both size budgets, dependency DAG (434 modules / 1643
  dependencies), dead-code, isolated npm-pack and compatibility matrices,
  compat-dist smoke, parity and wire provenance. Final gzip sizes are core
  **44973/45000 B** and compat **9999/10000 B**. Parity remains 1034 total /
  101 active / 933 mapped-pending with zero dirty ledgers and zero errors.
- After the pack/matrix refresh, real React 17.0.2 createGrid passes pre-mount
  row+column reveal and Find navigation to row 45 / `c9`, then data/context
  updates, menu open/close and destroy without page or console errors. The
  prop-only standalone React17 `<CompatGrid>` path remains separately
  unverified.
- A transient short-data reset observation was initially suspected to be
  scroll restoration; §108 records the round100 isolation result: REF's prior
  offset is only the row-exit animation state, not a stable restoration
  contract, so no corresponding OpenGrid behavior is required.

## 108. Round-100 menu wheel ownership and detached anchors

- With `suppressScrollWhenPopupsAreOpen: true`, the menu's non-passive wheel
  listener must be attached to a real layout element. The React bridge root is
  `display: contents`; Chromium dispatches wheel events in that subtree as
  non-cancelable, so preventing default there did not stop scrolling. The
  guard now resolves `.og-scroll` (falling back to its supplied root), retains
  the exact target and removes the listener from that node during cleanup.
- REF locks grid wheels for the column menu but not for the direct or
  menu-launched column chooser. OpenGrid therefore installs the guard only for
  `kind: "menu"` and tears it down during menu-to-chooser handoff.
- While a menu is open, a root-subtree `MutationObserver` checks that the
  original anchor remains connected. Horizontal virtualization can unmount a
  header after `findNext()` or `ensureColumnVisible()`; when that column is
  still present and visible in the store, disconnect routes through the normal
  `dismissPopup()` path, closing the popup and emitting
  `columnMenuVisibleChanged({ visible: false })`. A hidden or already removed
  column instead follows the existing model-change rules, preserving REF's
  orphan menu after hide-then-remove. Vertical scrolling and small horizontal
  scrolling that leave the anchor mounted do not close the menu.
- `menu-feature.ts` stays at **350 lines**; the DOM guard lives in
  `menu-anchor-guard.ts`. Focused coverage includes direct listener/observer
  cleanup and both-host Chromium flows for menu versus chooser wheel behavior,
  connected anchors, Find-driven detachment and the visible-event pair.
- The round99 short-data scroll-restoration candidate is resolved as a REF
  animation artifact rather than an OpenGrid defect. Across stable/different
  row ids, empty and short datasets, direct replacement, manual scrolling and
  1000 ms settlement, settled REF and OG agree. REF's `scrollTop: 1080` can
  survive only while exiting rows still occupy layout; after roughly
  400–450 ms it clamps to 0, and later restoring 60 rows leaves it at 0.
- Full `verify:m7` result: **PASS** — 174 Vitest files / 1606 tests, coverage
  99.17% statements / 97.23% branches / 98.84% functions / 99.17% lines,
  139/139 product-browser tests, 639/639 differential tests, core/compat
  44973/9999 B, 436 modules / 1646 dependencies, and parity 1034 total /
  101 active / 933 mapped-pending with 0 dirty ledgers and 0 errors.

## 109. Round-101 custom-action popup replacement and button suppression

- Activating a custom item can synchronously call `showColumnChooser()` or
  `showColumnMenu()` from pointer, Enter or a submenu. The old menu's unconditional
  post-action close must not dismiss that replacement: the popup layer closes
  only when the controller still holds the request belonging to the activating
  menu. Normal actions therefore close their own menu, while chooser handoff
  keeps REF's `chooser visible:true -> old menu visible:false` order.
- For a custom action that replaces menu `c1` with menu `c2`, REF emits
  `menu c1 visible:true -> menu c1 visible:false -> menu c2 visible:true`.
  OpenGrid tracks synchronous menu activation and emits the old menu's close
  before opening the replacement. Direct API-to-API replacement is unchanged;
  the previously recorded single-surface structural delta remains distinct.
- The round100 detachment guard observes `request.restoreTarget`, the header
  cell, rather than `request.anchor`, which may be the menu-button span.
  Applying `suppressHeaderMenuButton: true` while a button-opened menu is open
  removes only that span and now leaves the menu alive. Horizontal header
  virtualization still disconnects the cell and closes the menu.
- Regression coverage exercises click, Enter, cross-column menu and submenu
  actions, exact visibility sequences, and runtime button suppression in both
  hosts. `menu-feature.ts` remains at **350 lines**; no size budget or lint
  limit was increased.
- Full `verify:m7` result: **PASS** — 174 Vitest files / 1606 tests, coverage
  99.17% statements / 97.23% branches / 98.84% functions / 99.17% lines,
  139/139 product-browser tests, 641/641 differential tests, core/compat
  44973/9999 B, 436 modules / 1646 dependencies, and parity 1034 total /
  101 active / 933 mapped-pending with 0 dirty ledgers and 0 errors.

## 110. Round-102 checked-item roles and column-definition callbacks

- A custom item with a boolean `checked` is a checkbox item even when
  `menuItemRole` is omitted; explicit `menuitemradio` and `menuitem` roles
  still win. An explicit `menuitemcheckbox` without `checked` instead falls
  back to a plain `menuitem` with no `aria-checked`. These rules apply at every
  submenu depth.
- REF keeps the tick for `{ checked: true, menuItemRole: "menuitem" }` while
  omitting `aria-checked`. Visual checked state therefore has its own
  `og-menu-option-checked` class, independent of the ARIA role. Radio and
  checkbox roles now preserve explicit `false` as `aria-checked="false"`.
- `colDef.columnMenuItems`, inherited `defaultColDef.columnMenuItems` and
  `colDef.mainMenuItems` accept callback functions as well as arrays. Their
  precedence remains per-column `columnMenuItems`, grid `getColumnMenuItems`,
  legacy `mainMenuItems`, then grid `getMainMenuItems`. Column-definition
  callbacks receive `columnGroup: null` and no `colDef` key; grid callbacks
  retain `colDef`. The compat types include the TS 4.9-compatible callback
  union and shared item-list alias.
- Unit and both-host Chromium coverage assert root/nested roles, ARIA, ticks,
  explicit-role behavior, inherited callbacks, precedence, callback keys and
  live context. The unmodified AGY F2 sequence matches exactly. F1's semantic
  role/ARIA/tick matrix matches; its raw serializer still distinguishes REF's
  tick DOM from OpenGrid's CSS check and does not reliably open REF's submenu,
  so the permanent spec drives and asserts that nested flow explicitly.
- The previously observed header-action `value: null` versus `undefined` and
  menu Home/End behavior remain minor unverified residuals, not part of this
  fix. Full `verify:m7` result: **PASS** — 174 Vitest files / 1608 tests,
  coverage 99.17% statements / 97.23% branches / 98.84% functions / 99.17%
  lines, 139/139 product-browser tests, 643/643 differential tests, core/compat
  44992/9999 B, 436 modules / 1646 dependencies, and parity 1034 total /
  101 active / 933 mapped-pending with 0 dirty ledgers and 0 errors.

## 111. Round-103 chooser post-process event sources

- Direct `showColumnChooser()` uses the prior popup restore target when one
  exists, otherwise `document.activeElement` when it is a non-body element,
  and only then `document.body`. A focused header root, body grid cell or
  external button is therefore passed through as `eventSource`; body focus
  still yields `document.body`. This narrows §4's initial body-only observation
  to the no-focused-element fallback.
- Choosing `Choose Columns` from a button/API-opened menu retains the original
  menu button. A contextmenu-opened menu itself still receives
  `eventSource:null` plus its `mouseEvent`, but the handed-off chooser receives
  the launching column header's label layer, with the header root as fallback
  for a custom header without the standard label. OpenGrid maps that label
  layer to `.og-sort` or `.og-header-label`; exact tag/class remain
  implementation-specific.
- `column-menu-round103.spec.ts` covers body/header/cell/external-button focus
  and sortable/non-sortable context-menu handoffs on both hosts. The unmodified
  AGY confirmation probe agrees on all five launch paths. Focused Chromium
  verification passed **20/20** across rounds 1, 44, 45, 101, 102 and 103.
  Full `verify:m7` result: **PASS** — 174 Vitest files / 1608 tests,
  coverage 99.17% statements / 97.23% branches / 98.84% functions / 99.17%
  lines, 139/139 product-browser tests, 644/644 differential tests, core/compat
  44992/9999 B, 436 modules / 1646 dependencies, and parity 1034 total /
  101 active / 933 mapped-pending with 0 dirty ledgers and 0 errors.

## 112. Round-104 bottom-anchored header row identity

- Header group depth changes previously keyed React header rows by their
  top-down index. Hiding or revealing a deep group moved the leaf row to a
  different key and remounted every still-visible leaf header, even though its
  column remained present. The disconnected restore target made the anchor
  guard dismiss a live menu and sent chooser Close/Escape focus to `body`, so
  the following Enter no longer sorted the launcher column.
- Header rows now use the bottom-anchored key `rows.length - row`. The leaf row
  keeps a stable key when depth grows or shrinks; intermediate rows may still
  mount or unmount. Visual order and `aria-rowindex` remain top-down, and the
  anchor guard and popup focus logic are unchanged.
- `column-menu-round104.spec.ts` covers button/API/contextmenu menu survival
  and visibility-event silence across depth shrink, chooser grow/shrink with
  Escape, Close and subsequent Enter sorting, and a sibling-column definition
  wrap. It asserts both the connected state and exact DOM-node identity of the
  launching header on both hosts.
- The unmodified AGY confirmation probe now reports exact REF/OG matches for
  C1 depth changes from all routes, C2 locked/select-all keyboard controls, C3
  same-tick API compositions and C4 sibling wrapping. Focused verification
  passed 17 unit tests and 29 adjacent Chromium tests.
- Full `verify:m7` result: **PASS** — 174 Vitest files / 1608 tests,
  coverage 99.17% statements / 97.24% branches / 98.84% functions / 99.17%
  lines, 139/139 product-browser tests, 647/647 differential tests, core/compat
  44996/9999 B, 436 modules / 1646 dependencies, and parity 1034 total /
  101 active / 933 mapped-pending with 0 dirty ledgers and 0 errors. The two
  carried residuals from round104 remain chooser definition order after
  `moveColumns` and the OpenGrid close button's Tab-stop participation.

## 113. Round-105 keyboard menu entry and ordinary grid navigation

- Focused leaf headers now handle `Alt+ArrowDown` through the existing menu
  request path. The real menu-button span remains the popup event source,
  keyboard activation supplies no mouse event, empty item lists and suppressed
  buttons remain no-ops, group headers do not open a column menu, and Escape
  restores focus to the header. This also provides the keyboard route to the
  column chooser.
- Non-spreadsheet, non-full-row-edit grids share a basic keyboard controller.
  It provides one roving Tab stop across headers and body cells, row-major Tab
  and Shift+Tab traversal, header parent/child arrow navigation, row-0/header
  Up-Down transitions and horizontal/vertical reveal before focusing mounted
  virtualized targets. Header lookup is row-aware depth-first search, so a
  top-level placeholder and the leaf sharing its column id remain distinct Tab
  positions.
- The root basic handler is conditionally spread only when the spreadsheet and
  full-row controllers are inactive; an explicit `onKeyDown={undefined}` had
  temporarily overwritten the spreadsheet handler. Full-row header navigation
  now leaves `Alt+ArrowLeft` and `Alt+ArrowRight` for the existing 2px resize
  path.
- A second terser pass after esbuild covers every package entry and rewrites
  source maps. This absorbs the added navigation code without changing the
  45000/10000 B gzip budgets or the 350-line source limit.
- `column-menu-round105.spec.ts` and `keyboard-round105.spec.ts` add seven
  both-host cases for menu suppression and event envelopes, composed sorting,
  chooser depth shrink, flat and grouped Tab order, row-major body traversal,
  pinned/virtualized reveal and full-row resize. Row-aware header unit tests
  cover the duplicate placeholder/leaf id and hierarchy targets. The three
  unmodified AGY probes also replay with matching semantic focus and action
  sequences.
- Full `verify:m7` result: **PASS** — 174 Vitest files / 1610 tests, coverage
  99.18% statements / 97.16% branches / 98.85% functions / 99.18% lines,
  139/139 product-browser tests, 654/654 differential tests, core/compat
  43859/9704 B, 437 modules / 1650 dependencies, and parity 1034 total /
  101 active / 933 mapped-pending with 0 dirty ledgers and 0 errors. React
  17/18/19 pack/matrix, TS 4.9/5.9 resolver checks, compat-dist smoke, vendor
  provenance and wire conformance passed.
- Residual observations: after each H3 reveal step OpenGrid's center
  `scrollLeft` remains a constant 16px above REF while the focused column and
  pinned transition agree; no reveal formula was changed merely to chase that
  offset. Pinned top/bottom summary rows are outside the ordinary data-row
  navigation added here and were not newly specified. The two round104 chooser
  residuals also remain open.

## 114. Round-106 focus identity, guards and pinned-row traversal

- Ordinary-grid cell lookup now accepts both `gridcell` and `rowheader`, so the
  row-number column participates in header-to-body Tab, body Shift+Tab and
  ArrowLeft without trapping focus. ArrowLeft from the first data header to
  the synthetic row-number header stays on the data header, matching REF and
  preserving Alt+ArrowDown menu access. Full-row header navigation also leaves
  Alt+ArrowDown for the menu controller.
- The basic controller records the logical header position separately from
  the column id. This distinguishes repeated placeholder and leaf ids in
  uneven grouped trees; `headerTabOrder` walks the complete logical tree and
  stable-sorts all paths by visual header row, retaining every intermediate
  placeholder stop.
- Pinned top, ordinary body and pinned bottom rows share one area/row/column
  navigation model. ArrowUp/Down and row-major Tab/Shift+Tab cross their
  boundaries, and ordinary pointer focus enters the same model only when
  neither spreadsheet nor full-row editing owns keyboard handling.
- Focus retries are cancelled by a per-root generation token, a newer key or
  pointer interaction, and whenever a menu or dialog owns focus. Zero-row
  ArrowDown no longer schedules a body retry. Focused body navigation also
  remembers its previous row and clamps to the last remaining row, or returns
  to the column header, when data shrink unmounts the active node.
- All ordinary headers and cells now stay at `tabIndex={-1}` in React. Two
  1px tab guards handle external forward and reverse entry, revealing the
  first header or last body/pinned cell even when its original node was
  virtualized away. Exiting at a true boundary finds the adjacent external
  tabbable element rather than trapping focus.
- `keyboard-round106.spec.ts` adds six both-host cases for row-number and menu
  keys, full-row Alt+ArrowDown, stale retry/menu composition, pinned rows,
  three-level uneven headers, guard re-entry after horizontal unmount and row
  shrink. `header-window.test.ts` adds the nine-position uneven tree order.
  Focused keyboard runs passed 16 adjacent tests and 17 full-row/pointer/batch
  tests; the unmodified AGY probe scenarios and prior virtualization paths
  were replayed against both hosts.
- Full `verify:m7` result: **PASS** — 174 Vitest files / 1611 tests, coverage
  99.18% statements / 97.16% branches / 98.85% functions / 99.18% lines,
  139/139 product-browser tests, 660/660 differential tests, core/compat
  44842/9704 B, 437 modules / 1652 dependencies, and parity 1034 total /
  101 active / 933 mapped-pending with 0 dirty ledgers and 0 errors. React
  17/18/19 pack/matrix, TS 4.9/5.9 resolver checks, compat-dist smoke, vendor
  provenance and wire conformance passed.
- Detail/tree-data rows and non-editing batch keyboard navigation remain
  unverified under this ordinary-grid model; no defect is claimed for them
  without a public-API browser reproduction. The H3 16px center-scroll offset
  and the two round104 chooser residuals remain open.

## 115. Round-107 focus ownership and logical arrow context

- Data-shrink recovery now acts only when focus was lost from the previous
  body cell or remains on the bottom entry guard. An external input/button,
  a column header or another live focused element keeps focus and clears the
  stale restoration claim. Leaving the grid through a boundary Tab also
  clears the previous body position, while ordinary pointer navigation keeps
  its claim for a later shrink.
- Pending cell reveals record their intended row before the virtualized node
  mounts. A 60-to-2-row shrink during bottom-guard entry cancels the vanished
  row-59 target and focuses the new last cell instead of leaving focus on the
  invisible guard. Zero ordinary rows now return to the last pinned-top cell
  when one exists; with no pinned-top row they return to the same header.
- Header arrow handling retains the logical path index across consecutive
  arrows. A placeholder-backed `c1` at row 1 returns to its group instead of
  treating the mounted leaf DOM row as the starting point, and `b3` at row 2
  returns to its parent group. ArrowDown from a placeholder path still enters
  the first available body/pinned row, preserving the established top-level
  `c1` behavior; real groups descend to their first child.
- `keyboard-round107.spec.ts` adds four both-host cases for external/header/
  after-button focus preservation, full grouped arrow round-trips, pending
  guard-reveal shrink and pinned-top fallback followed by menu sorting. The
  three unmodified AGY probes replay their target sequences in agreement.
  The round105 uneven-header ArrowDown regression was caught in the adjacent
  run and preserved before the full gate.
- Full `verify:m7` result: **PASS** — 174 Vitest files / 1611 tests, coverage
  99.18% statements / 97.16% branches / 98.85% functions / 99.18% lines,
  139/139 product-browser tests, 664/664 differential tests, core/compat
  **45000/9704 B**, 437 modules / 1652 dependencies, and parity 1034 total /
  101 active / 933 mapped-pending with 0 dirty ledgers and 0 errors. React
  17/18/19 pack/matrix, TS 4.9/5.9 resolver checks, compat-dist smoke, vendor
  provenance and wire conformance passed.
- The remaining batch-editor Enter close focus difference belongs to M6 and
  is unchanged: REF restores the staged cell while OpenGrid drops to `body`.
  Public compat does not activate detail/tree/row-group options, and core
  spreadsheet mode is not wired through that harness, so those areas remain
  unverified here. H3 and the two round104 chooser residuals remain open.

## 116. Round-108 external focus traversal and row-identity replacement

- Boundary Tab/Shift+Tab now walks outward through candidate controls and
  accepts a candidate only when the browser actually focuses it. Hidden,
  `display:none`, `visibility:hidden`, hidden-input and fieldset-disabled
  neighbors no longer cause a prevented default to strand focus in the grid.
  If no external candidate can receive focus, the existing blur fallback
  remains.
- Basic root blur distinguishes an intentional move out of the grid (or into
  a column header) from removal of the focused cell during a row replacement.
  The former cancels pending reveals and clears the previous-cell claim; the
  latter leaves that claim available for connectedness-based recovery. This
  prevents a background click or explicit `.blur()` followed by data shrink
  from pulling focus back into the grid.
- Row recovery no longer requires the old row index to be out of range. When
  the previous node disconnected, equal-length and longer replacements with
  new row ids restore the same area/row/column; ordinary shrink still clamps
  to `rowCount - 1`. Pinned-top and pinned-bottom replacements restore their
  coordinate only while that row remains in range. A pinned-area shrink below
  the old index retains the established drop-to-`body` behavior, and zero
  ordinary rows still prefer the last pinned-top cell before header fallback.
- With no visible column paths, both guards become non-tabbable and the
  ordinary scroll container is explicitly removed from the sequential focus
  order, avoiding Chromium's scrollable-div focus stop. Row-edit keeps its
  prior scroll-container behavior.
- `keyboard-round108.spec.ts` adds four both-host cases for hidden/disabled
  external neighbors, explicit and pointer blur followed by shrink, body and
  pinned new-id replacements plus `getRowId` changes, and all-columns-hidden
  Tab/Shift+Tab pass-through. The three unmodified AGY probes replay the
  reported H1/H2/M1/M2 sequences in agreement, including scrolled row 45 and
  pinned-bottom replacement.
- The first full gate caught four scaled row-drag auto-scroll failures:
  replacement recovery was refocusing the cell after the originating grip
  unmounted. A round107 matrix A/B passed 8/8, confirming the regression; root
  blur now also relinquishes the previous cell when focus moves into an inner
  `button`, including the row grip. The two scaled-drop cases explicitly
  prefocus the source cell before dragging. Rebuilt-matrix row-order
  verification then passed **8/8**.
- Focused verification passed **18/18** round105–108 keyboard tests, **21/21**
  keyboard/full-row/pointer/retarget/batch-adjacent tests and **2 files / 8**
  header/focus unit tests. `grid.tsx` remains **350 lines**,
  `basic-keyboard.ts` is **307 lines**, and the new spec is **175 lines**;
  limits were not raised. Final focused core/compat gzip is
  **44991/9704 B** after removing the redundant active-element scan in favor
  of the blur ownership rule.
- Full `verify:m7` result: **PASS**, exit 0. Vitest **174 files / 1611 tests**,
  coverage **99.18 / 97.16 / 98.85 / 99.18** statements/branches/functions/
  lines; product browser **139/139**; differential/wire Chromium **668/668**;
  core/compat gzip **44991/9704 B**; DAG **437 modules / 1652 dependencies**;
  parity **1034 total / 101 active / 933 mapped-pending**, 0 dirty ledgers and
  0 errors. React17/18/19 pack/matrix, TS4.9/5.9 resolver checks, 120/116/118
  package license checks, compat-dist smoke, vendor provenance and SSRM wire
  conformance passed. `generate:llms --check`, ESLint, TypeScript build and
  dead-code checks passed inside the gate.
- The remaining batch-editor Enter close focus difference belongs to M6 and
  is unchanged. Public compat does not activate custom cell/header renderers,
  `headerValueGetter`, detail/tree/row-group options, and core spreadsheet mode
  is not wired through that harness, so those areas remain unverified here. H3
  and the two round104 chooser residuals remain open.

## 117. Round-109 chooser focus restoration and stable popup parent

- The popup layer now retains the `popupParent` resolved for the current
  `openSequence`. A live option update while a menu or chooser is open no
  longer re-portals that surface: nested submenus, search value and active
  element remain intact, and Escape continues through the original popup.
  Closing and opening another surface reads the latest parent, including a
  change back to `document.body` when the option is cleared.
- Chooser restoration now re-registers the saved ordinary or pinned cell.
  Because `column-menu` and `react` are separate package entry bundles with
  separate module state, the popup marks the restore target only around its
  synchronous focus call and the grid root consumes that marker through the
  existing `basicFocus` path. Arbitrary programmatic `cell.focus()` does not
  acquire this ownership; outside-click and menu-close behavior are unchanged.
- `cellNav` shares pinned/body row-index reading without changing its area or
  validity rules. This equivalent contraction offsets the restoration code;
  `grid.tsx` remains **350 lines**, `basic-keyboard.ts` **307 lines**, and the
  new spec is **202 lines**. Final focused core/compat gzip is
  **45000/9704 B**, within the unchanged **45000/10000 B** limits.
- `column-menu-round109.spec.ts` adds two both-host cases for Escape and
  `hideColumnChooser()` followed by ordinary shrink, equal-length new-ID
  replacement and pinned replacement; settled programmatic focus after shrink;
  open submenu parent stability; filtered-chooser focus/search stability; and
  adoption of an updated parent only on later opens. Focused verification
  passed **20/20** across keyboard rounds105–109, **4/4** popup lifecycle
  round18 and **3 files / 10 tests** in header/focus/menu unit suites.
- The unmodified AGY C3 chooser/API-hide sequence now matches. Probe6 A/B/C
  also match; its D sequence is distinct. At the probe's 180 ms checkpoint REF
  can retain the outgoing programmatic-focus row until row-removal animation
  settles, while a later main diagnostic found `body` on both hosts. The new
  regression therefore checks the settled result rather than treating that
  transient stale row as navigation ownership. Probe C1's remaining textual
  aggregate differences are generated element ids; the semantic container,
  focus identity, search and Escape results agree.
- Full `verify:m7`: **PASS** (exit 0). Vitest **174 files / 1611 tests**;
  coverage **99.18 / 97.16 / 98.85 / 99.18** statements/branches/functions/
  lines; product browser **139/139**; differential/wire Chromium **670/670**
  plus vendor provenance **2/2**; core/compat gzip **45000/9704 B**; DAG
  **437 modules / 1652 dependencies**; parity **1034 total / 101 active /
  933 mapped-pending**, 0 dirty ledgers / 0 errors. React17/18/19 pack/matrix,
  TS4.9/5.9 resolver checks, compat-dist smoke, release docs, ESLint,
  TypeScript and dead-code checks also passed.
- H3, round104 chooser ordering/close-button Tab order and M6 batch-editor
  Enter-close focus remain recorded residuals. Unsupported custom
  renderer/header-value/detail/tree/row-group surfaces and core spreadsheet
  remain unverified rather than inferred from source.

## 118. Round-110 chooser close ownership and opening-container geometry

- Chooser close restoration now follows only the rule for focus that fell to
  `body` while the dialog was closing, not every gesture-close flag. Clicking
  the title-bar close button after moving focus to an external input or another
  grid cell therefore leaves that focus and its keyboard ownership untouched.
  A close from within the chooser still restores the launching cell and applies
  the one-shot `__ogR` registration from §117. Menu gesture restoration is
  unchanged.
- The pinned opening menu parent is also an outside-pointerdown close surface,
  alongside the live grid and current popup-parent surfaces. After `popupParent`
  changes, pressing outside the menu but inside its original container still
  dismisses it; the new container and grid paths continue to dismiss as before.
- The opening-parent ref retains the opening position parent as well as the
  portal parent. An open chooser therefore keeps its original coordinates when
  the live option changes, while the next `openSequence` adopts both current
  containers. Same-tick option update plus open already used the new values and
  remains unchanged.
- `column-menu-round110.spec.ts` adds two both-host regressions for close from
  dialog/external/alternate-cell focus followed by row shrink, and for original
  container dismissal plus stable chooser position. The original AGY CR1,
  CR1b, PP2 and PP3 outputs now match; R3 ordinary focus, GS1 grouped pinned
  columns and GS3 focused-column hide/removal probes also match. Focused runs
  passed **2/2** new tests, **24/24** popup/round109/keyboard selections and
  **3 files / 10 tests** in header/focus/menu unit suites.
- `popup-layer.tsx` is **103 lines**, `menu-popup.tsx` **316 lines**, and the
  new spec **155 lines**. Core/compat gzip remains **45000/9704 B** within the
  unchanged limits; no line or size budget was raised.
- Full `verify:m7`: **PASS** (exit 0). Vitest **174 files / 1611 tests**;
  coverage **99.18 / 97.16 / 98.85 / 99.18** statements/branches/functions/
  lines; product browser **139/139**; differential/wire Chromium **672/672**
  plus vendor provenance **2/2**; DAG **437 modules / 1652 dependencies**;
  parity **1034 total / 101 active / 933 mapped-pending**, 0 dirty ledgers /
  0 errors. React17/18/19 pack/matrix, TS4.9/5.9 resolver checks, compat-dist
  smoke, release docs, ESLint, TypeScript and dead-code checks also passed.
- H3, round104 chooser ordering/close-button Tab order and M6 batch-editor
  Enter-close focus remain recorded residuals. Unsupported custom
  renderer/header-value/detail/tree/row-group surfaces and core spreadsheet
  remain unverified rather than inferred from source.

## 119. Round-111 synchronous replacement close and body dismissal surface

- `dismissPopup()` now flushes the controller close before clearing menu state.
  The passive popup effect can therefore restore focus and register the saved
  cell before an immediate `hideColumnChooser()` followed by
  `showColumnChooser()` resolves the next request's restore target. Sync,
  microtask and `setTimeout(0)` replacement choosers retain body, header and
  pinned-top origins; a later row shrink clamps the same owned navigation
  point instead of falling back to the dying search input or `body`.
- Menu pointerdown dismissal now always includes `document.body` in addition
  to the pinned opening parent and live grid/popup-parent surfaces. With an
  explicit popup parent, unrelated body siblings and external inputs now
  dismiss on a real press as in v37. Programmatic focus without a pointer
  gesture still leaves the menu open. Because body does not contain the root
  `html` node, the recorded below-body outside-html behavior is unchanged.
- `column-menu-round111.spec.ts` adds two both-host regressions covering all
  three replacement timings from body/header/pinned-top origins, Escape and
  shrink behavior, plus initial and updated explicit parents, background and
  input presses, and programmatic focus. The original AGY probe4 S1 and probe5
  P1 now match; probe6 C1 closes in both parent-update stages. Probe5's
  pinned-top textual label lacks the pinned-row-index fallback; the new driver
  reads it and verifies `gridcell:b:t-0`.
- Probe1 R1b/R2/R3/R4 and probe3 S1/S2/S3/S4/S4b/S7 retain matching close and
  visible-event behavior, including close-listener reopen. Focused runs passed
  **2/2** new tests, **26/26** existing popup/round109/round110/keyboard
  selections and **3 files / 10 tests** in header/focus/menu unit suites.
- `menu-feature.ts` remains **350 lines**, `menu-popup.tsx` **316 lines**, and
  the new spec **158 lines**. Core/compat gzip remains **45000/9704 B** within
  the unchanged limits; no line or size budget was raised.
- Full `verify:m7`: **PASS** (exit 0). Vitest **174 files / 1611 tests**;
  coverage **99.18 / 97.16 / 98.85 / 99.18** statements/branches/functions/
  lines; product browser **139/139**; differential/wire Chromium **674/674**
  plus vendor provenance **2/2**; core/compat gzip **45000/9704 B**; DAG
  **437 modules / 1652 dependencies**; parity **1034 total / 101 active /
  933 mapped-pending**, 0 dirty ledgers / 0 errors. React17/18/19 pack/matrix,
  TS4.9/5.9 resolver checks, compat-dist smoke, release docs, ESLint,
  TypeScript and dead-code checks also passed.
- H3, round104 chooser ordering/close-button Tab order and M6 batch-editor
  Enter-close focus remain recorded residuals. Unsupported custom
  renderer/header-value/detail/tree/row-group surfaces, interactive chooser
  drag/resize and core spreadsheet remain unverified rather than inferred
  from source.

## 120. Round-112 close-reentrancy ownership and own-button pointerup

- `dismissPopup()` now captures the outgoing open sequence and clears
  `openKind`, chooser subscription and menu guards before flushing close. A
  replacement opened synchronously by focus restoration owns its own state;
  the outer close cannot clear it or remove its guards. `closingKind` lets
  the replacement's first `visible:true` emit the old surface's pending
  `visible:false` first, while the sequence check suppresses a duplicate
  outer false event. Menu-to-chooser handoff still recognizes the closing
  menu during this interval.
- The menu header-button pointerup/pointercancel suppressor is now one-shot
  and removes itself when the gesture ends, so synchronous popup unmount no
  longer cancels it. It only suppresses a pointerup inside the closing
  request's own anchor. Same-column presses therefore remain toggle-closed
  after click or API open, while another column's button performs the usual
  close-old/open-new sequence.
- `column-menu-round112.spec.ts` adds two both-host regressions for
  focus-reopened menu/chooser replacement, ordered visible events, second
  Escape and API dismissal, replacement-menu wheel locking, chooser live
  visibility sync, and own/other-column button gestures from both open
  routes. Unmodified AGY probe5 P5 matches completely. Probe4 D1/D2 match in
  menus, guards, dismissal and event order; their aggregate mismatch is the
  recorded REF license console text, and D3 remains the §13 exceptional-path
  mount-time re-entry delta.
- Focused runs passed **2/2** new tests, **29/29** menu/keyboard conformance
  selections and **68 files / 573 tests** in core menu/react and compat
  column-menu unit suites. `menu-feature.ts` remains exactly **350 lines**,
  `menu-popup.tsx` is **308 lines**, and the new spec is **181 lines**.
  Core/compat gzip remains **45000/9704 B**; no line or size budget changed.
- Full `verify:m7`: **PASS** (exit 0). Vitest **174 files / 1611 tests**;
  coverage **99.18 / 97.16 / 98.85 / 99.18** statements/branches/functions/
  lines; product browser **139/139**; differential/wire Chromium **676/676**
  plus vendor provenance **2/2**; core/compat gzip **45000/9704 B**; DAG
  **437 modules / 1652 dependencies**; parity **1034 total / 101 active /
  933 mapped-pending**, 0 dirty ledgers / 0 errors. React17/18/19 pack/matrix,
  TS4.9/5.9 resolver checks, compat-dist smoke, release docs, ESLint,
  TypeScript and dead-code checks also passed.
- The unexpanded A4 open→hide→open chooser chain and A1 replacement-menu
  action-focus difference were not established as new user-visible defects.
  H3, round104 chooser ordering/close-button Tab order and M6 batch-editor
  Enter-close focus remain recorded residuals. Unsupported custom
  renderer/header-value/detail/tree/row-group surfaces, interactive chooser
  drag/resize and core spreadsheet remain unverified rather than inferred
  from source.

## 121. Round-113 same-click header activation and drag suppression

- `OgHeaderMenuButton` now opens on native `click` instead of every primary
  `pointerup`. A press that starts on a body cell, page background or another
  header button and is released over a menu button no longer opens the target
  column. Normal same-button clicks still open, and the existing pointerdown
  prevention keeps header focus and drag behavior unchanged.
- The one-shot outside-dismiss suppressor now handles the matching `click`
  inside the closing request's own anchor rather than suppressing pointerup.
  Its pointerup/cancel cleanup and zero-delay fallback remove a click listener
  when no matching click follows, so a cross-element drag cannot swallow the
  next legitimate click. Other-column clicks continue to close B and open A.
- `column-menu-round113.spec.ts` adds one both-host test for open outside→A,
  own-B→A, closed body-cell→A and closed outside→A drags, exact visible-event
  counts, and a subsequent normal click after every drag.
- Focused runs passed **1/1** new dual-host test, **34/34** menu/keyboard/
  pointer conformance selections and **68 files / 573 tests** in core
  menu/react and compat column-menu unit suites. AGY probe4 C1/C2 and probe5
  P5 match completely; probe2 P1/P2/P3/P5/P6/P7 also match. P4's first pad
  center is covered by OG's open menu, so it is not the clean outside-pad
  gesture established by C1 and the formal regression.
- `menu-feature.ts` remains **350 lines**, `menu-popup.tsx` is **322 lines**,
  `header-menu-button.tsx` is **62 lines**, and the new spec is **134 lines**.
  Core/compat gzip is **44997/9704 B**; no line or size budget was raised.
- Full `verify:m7`: **PASS** (exit 0). Vitest **174 files / 1611 tests**;
  coverage **99.18 / 97.16 / 98.85 / 99.18** statements/branches/functions/
  lines; product browser **139/139**; differential/wire Chromium **677/677**
  plus vendor provenance **2/2**; core/compat gzip **44997/9704 B**; DAG
  **437 modules / 1652 dependencies**; parity **1034 total / 101 active /
  933 mapped-pending**, 0 dirty ledgers / 0 errors. React17/18/19 pack/matrix,
  TS4.9/5.9 resolver checks, compat-dist smoke, release docs, ESLint,
  TypeScript and dead-code checks also passed.
- Round112's A4 4a chain and A1 action-focus difference remain unexpanded
  observations. H3, round104 chooser ordering/close-button Tab order and M6
  batch-editor Enter-close focus remain recorded residuals. Unsupported
  custom renderer/header-value/detail/tree/row-group surfaces, interactive
  chooser drag/resize and core spreadsheet remain unverified rather than
  inferred from source.

## 122. Round-114 menu-item clicks and pointer ownership

- Menu options activate on native `click` instead of every primary
  `pointerup`. A drag from Sort Ascending to Sort Descending or Reset Columns
  no longer executes the release target; the menu stays open and column state
  is unchanged. Programmatic and assistive `menuitem.click()` now activates
  the item and applies the same action/close path as a real click.
- Header-button activation distinguishes a genuine replacement from the
  pointerdown dismissal that precedes a real click. When no pointerdown has
  dismissed the menu, a programmatic click on the same column toggles it
  closed; a click on another column emits ordered `visible:false` for the old
  menu before `visible:true` for the replacement.
- The one-shot header-click suppressor is scoped to the initiating
  `pointerId`. Another pointer's up/cancel or click cannot consume the first
  pointer's pending suppression. Synthetic clicks without a pointerId retain
  the prior own-button behavior, while a non-own pointerless click leaves the
  pending suppressor alive for its original gesture.
- `column-menu-round114.spec.ts` adds two both-host tests covering cross-item
  drag, programmatic item activation and sort state, same/other programmatic
  header clicks with exact events, and concurrent pointer interleaving
  followed by a normal click.
- Focused runs passed **2/2** new dual-host tests, **43/43** menu/keyboard/
  pointer conformance selections and **43 files / 385 tests** in the core
  menu/react unit selection. Unmodified AGY probe2 S1–S6 and probe4 C2 match;
  C1's drag/programmatic-item cases now match apart from the recorded
  direct-API/submenu surface-count difference, and C3 remains the known
  action-focus residual.
- `menu-feature.ts` is **349 lines**, `menu-popup.tsx` is **326 lines**,
  `header-menu-button.tsx` remains **62 lines**, and the new spec is **189
  lines**. Core/compat gzip is **44997/9704 B**; no line or size budget was
  raised.
- Full `verify:m7`: **PASS** (exit 0). Vitest **174 files / 1611 tests**;
  coverage **99.18 / 97.16 / 98.85 / 99.18** statements/branches/functions/
  lines; product browser **139/139**; differential/wire Chromium **679/679**
  plus vendor provenance **2/2**; core/compat gzip **44997/9704 B**; DAG
  **437 modules / 1652 dependencies**; parity **1034 total / 101 active /
  933 mapped-pending**, 0 dirty ledgers / 0 errors. React17/18/19 pack/matrix,
  TS4.9/5.9 resolver checks, compat-dist smoke, release docs, ESLint,
  TypeScript and dead-code checks also passed.
- The direct-API/submenu surface-count difference and C3 action-focus
  difference remain recorded residuals. H3, round104 chooser ordering/close-
  button Tab order and M6 batch-editor Enter-close focus are unchanged.
  Unsupported custom renderer/header-value/detail/tree/row-group surfaces,
  interactive chooser drag/resize and core spreadsheet remain unverified.

## 123. Round-115 submenu activation and context-menu replacement

- Submenu-parent activation shares one path for pointer clicks, Enter, Space
  and ArrowRight. Keyboard activation opens the child and focuses its first
  option when already open; pointer and programmatic parent clicks preserve
  root focus. Root arrow navigation now closes a child only when the open
  submenu belongs to the currently focused parent, so moving from another
  root item does not dismiss a programmatically opened child.
- Pointerless `contextmenu` replacement captures the previously announced
  column and emits its `visible:false` after the new column's `visible:true`.
  The outgoing event is emitted directly through the sink, leaving the new
  column's announced state available for later Escape/outside close. Same-
  column and fresh-open pointerless contextmenu sequences also match REF.
- `column-menu-round115.spec.ts` adds two both-host tests for Enter/Space/
  ArrowRight, hover-to-keyboard Pin Left activation, programmatic parent
  click followed by root ArrowDown, and exact other/same-column contextmenu
  visibility events through Escape.
- Focused runs passed **2/2** new dual-host tests, **38/38** menu/keyboard/
  pointer conformance selections and **40 files / 291 tests** in the core
  menu/react unit selection. Unmodified AGY probe5 C1/C2/C3/M3 and probe6
  K1/K2 all report `MATCH:true`; the main-session same/fresh contextmenu
  probe also matches.
- `menu-feature.ts` remains **349 lines**, `menu-popup.tsx` is **328 lines**,
  `header-menu-button.tsx` remains **62 lines**, and the new spec is **201
  lines**. Core/compat gzip is **44997/9704 B**; no line or size budget was
  raised.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **174 files / 1611 tests**,
  coverage **99.18 / 97.16 / 98.85 / 99.18** statements/branches/functions/
  lines, product browser **139/139**, differential/wire **681/681** and vendor
  provenance **2/2**. DAG **437 modules / 1652 dependencies**; parity **1034
  total / 101 active / 933 mapped-pending**, 0 dirty ledgers and 0 errors.
  React17/18/19 pack/matrix, TS4.9/5.9 resolver checks, compat-dist smoke,
  release docs, ESLint, TypeScript and dead-code checks also passed.
- Recorded direct-API stacking/submenu surface counts, action-focus, H3,
  round104 chooser ordering/close-button Tab order and M6 batch-editor focus
  residuals are unchanged. Unsupported custom renderer/header-value/detail/
  tree/row-group surfaces, interactive chooser drag/resize and core
  spreadsheet remain unverified.

## 124. Round-116 submenu indexes and context-button replacement

- `openSub` indexes the complete item array while keyboard roving `active`
  indexes only non-separator items. Parent-arrow dismissal now compares the
  full index of `focusable[active]`, so moving away from the owning parent
  closes its child, while moving within another parent does not use a
  separator-shifted index. Keyboard mount focus skips a disabled first child.
- Pointerless `contextmenu` on an explicitly empty item list now dismisses a
  previously open menu and emits its outgoing `visible:false`; a fresh empty
  target remains a no-op. API and real-pointer empty-target paths are
  unchanged.
- A menu opened through `contextmenu` has `request.eventSource === null`.
  For that origin only, left `pointerdown` on the same header button closes
  and immediately reopens the column, matching REF's event order and timing.
  The existing capture suppressor consumes the following native click.
  Button/API-origin menus retain close-on-pointerdown without reopening.
- The AGY round116 process exited on the geographic restriction before its
  report; the main session replayed its unmodified probes. Probe1 S2–S5 and
  probe3 G1–G6 match after the fixes. Probe2 R1 and non-stacking event/action
  cases match; remaining R2b/R2c/R3b/R3c/R4 differences are the recorded
  direct-API/chooser single-surface residual. Home/End remain the recorded
  minor focus-navigation residual.
- `column-menu-round116.spec.ts` adds four dual-host tests for parent
  navigation, disabled-first custom children, empty contextmenu replacement
  and source-specific same-button pointerdown reopening. It passed **4/4**;
  focused conformance passed **38/38**, and the menu/react Vitest selection
  passed **43 files / 385 tests**.
- `menu-feature.ts` is exactly **350 lines**, `menu-popup.tsx` **330**,
  `popup-layer.tsx` **103**, and the new spec **212**. Core/compat gzip is
  **44997/9704 B** under unchanged budgets.
- Full `verify:m7`: **PASS** (exit 0) on rerun — Vitest **174 files /
  1611 tests**; coverage **99.18 / 97.16 / 98.85 / 99.18**; product browser
  **139/139**; differential/wire Chromium **685/685**; vendor provenance
  **2/2**; DAG **437 modules / 1652 dependencies**; parity **1034 total /
  101 active / 933 mapped-pending**, 0 dirty ledgers / 0 errors. The first
  run had one OpenGrid `rich-select-round2` editor-start timeout among
  **684 passed**; it passed immediately when rerun sequentially and the
  complete rerun was green. React17/18/19 pack/matrix, TS4.9/5.9 resolver
  checks, compat-dist smoke, release docs, ESLint, TypeScript and dead-code
  checks also passed.
- Direct-API stacking and simultaneous menu+chooser surfaces, Home/End,
  action-focus, H3, round104 chooser ordering/close-button Tab order and M6
  batch-editor focus remain recorded residuals. Unsupported renderer/
  header-value/detail/tree/row-group surfaces, chooser drag/resize and core
  spreadsheet remain unverified.

## 125. Round-117 disabled-submenu entry and context-button click

- Hover-opened submenu keyboard entry now queries only enabled menuitems,
  so ArrowRight, Enter and Space skip a disabled first child. When a nested
  submenu has no enabled child, its initial roving index stays `-1` and focus
  remains on the parent; the root menu retains its index-0 disabled fallback.
  Arrow navigation is a no-op when the whole current layer is disabled, while
  mixed layers continue to visit disabled items as REF does.
- The header-button same-column early return now applies only when the old
  request has a non-null `eventSource`. A contextmenu-origin menu therefore
  dismisses and reopens on a programmatic button `click()`, with a fresh
  `menuButton` post-process source; an already button-origin menu still
  toggles closed.
- The unmodified AGY probe2 F1/F4 and probe1 P5 now match. F2/F3/F5/F6 and
  P1/P2/P4/P6/P7/P8's reported state/event conclusions were not changed by
  this patch. `column-menu-round117.spec.ts` adds seven dual-host tests for
  the three keyboard entry keys, keyboard/hover entry into an all-disabled
  child, all-disabled root arrows and origin-specific programmatic click.
- The new spec passed **7/7**; focused adjacent conformance passed **49/49**,
  and menu/react Vitest passed **43 files / 385 tests**. `menu-feature.ts`
  remains exactly **350 lines**, `menu-popup.tsx` is **331**, the new spec is
  **223**, and core/compat gzip remains **44997/9704 B**.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **174 files / 1611 tests**;
  coverage **99.18 / 97.16 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **692/692**; vendor provenance **2/2**; DAG
  **437 modules / 1652 dependencies**; parity **1034 total / 101 active /
  933 mapped-pending**, 0 dirty ledgers / 0 errors. React17/18/19 pack/matrix,
  TS4.9/5.9 resolver checks, compat-dist smoke, release docs, ESLint,
  TypeScript and dead-code checks also passed.
- Probe4 C1b additionally records REF `postProcessPopup` entries for
  `subMenu` opens while OpenGrid currently emits only the root column-menu
  callback. That public-callback observation was not part of the two
  reported fixes and needs a separate minimal confirmation. Alt+ArrowDown
  while open, context-event ordering, direct-API/chooser surface counts and
  the previously recorded focus/order residuals remain unchanged.

## 126. Round-118 submenu post-process envelope and pointer timing

- Every submenu open now reaches the existing public post-process outlet with
  `type: 'subMenu'`, the owning column and live options context. Its ten-key
  envelope uses the connected outer popup element, the launching parent
  menuitem and `rowNode: null`; hover and keyboard opens omit a mouse event,
  while pointer click forwards the native `click`. Keyboard re-entry into a
  hover-opened child fires again, and nested/all-disabled/empty children use
  their own parent item as source. Submenu opens still emit no column-menu
  visible event.
- Nested popup DOM now has a presentation outer element containing the actual
  `role="menu"` list, matching the callback's `ePopup` contract. The root
  keeps direct option children under its own `role="menu"` node. Pointer entry
  waits 300ms before opening, while click and keyboard entry open immediately;
  this prevents a fast click from being misreported as a hover open and keeps
  the native click event. Timer cleanup prevents stale hover opens after layer
  removal or activation of another parent.
- `column-menu-round118.spec.ts` adds six dual-host cases covering built-in
  hover/ArrowRight/Escape/Enter re-entry and DOM mutation, fast pointer click,
  three-level nesting, all-disabled children and empty children. The compat
  dialect test also checks live context, null rowNode and click forwarding.
- Focused verification passed **6/6** new tests, **21/21** round114–118
  adjacent conformance tests and **68 files / 573 tests** in menu/react/compat
  Vitest. Unmodified AGY probe1 PP1/PP2/PP3 and probe4 PP5 now match, as do
  probe4 X2b/S1/S2 and probe3 X1/X3/X4. `menu-feature.ts` and
  `menu-popup.tsx` remain exactly **350 lines**, the new spec is **234**, and
  core/compat gzip remains **44997/9704 B**.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **174 files / 1611 tests**;
  coverage **99.18 / 97.16 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **698/698**; vendor provenance **2/2**; DAG
  **437 modules / 1652 dependencies**; parity **1034 total / 101 active /
  933 mapped-pending**, 0 dirty ledgers / 0 errors. React17/18/19 pack/matrix,
  TS4.9/5.9 resolver checks, compat-dist smoke, release docs, ESLint,
  TypeScript and dead-code checks also passed. An initial full run caught
  two round102 direct-child selector regressions from a temporary root
  wrapper; the final nested-only wrapper passes those tests.
- The one-item all-disabled root's immediate initial ArrowRight (X2), direct
  API stacking in X5 and X6's header-focus/context-event observations remain
  recorded boundaries; they were not expanded into this callback fix.

## 127. Round-119 submenu timer cancellation and ancestor reopening

- Pending 300ms hover opens are now cancelled by keyboard focus movement and
  by pointer leave from the launching item. This prevents an unfocused parent
  from opening later and suppresses the associated stale `subMenu`
  post-process callback for both custom and built-in items.
- Each explicit hover/click open attempt advances a per-layer generation. The
  child layer key includes that generation, so returning from `L2` to its
  `L1` parent remounts the `L1` child, discards deeper `L2`/Leaf state and
  notifies `postProcessPopup` again. Clicking an already hover-open parent
  likewise remounts and forwards the native `click` event. Keyboard re-entry
  retains its direct focus-first-child path.
- `column-menu-round119.spec.ts` adds six dual-host cases for hover followed
  by ArrowDown, hover followed by pointer leave, hover-open then click and a
  second click, and `L1 -> L2 -> L1` descendant collapse with renewed
  notification. Focused verification passed **6/6** new tests, **29/29**
  round102/114–119 adjacent tests and **62 files / 454 tests** in column-menu
  Vitest. Unmodified AGY probes T1/T2/T3b/T4/T5/T5b/T8 and built-in T1b/T2b now
  match; S2/S3 and settled chooser S1b also match.
- `menu-feature.ts` and `menu-popup.tsx` remain exactly **350 lines**, the new
  spec is **166**, and core/compat gzip remains **44997/9704 B**. A second
  repeated click can additionally produce a REF-only eventless reprocess
  callback; the regression asserts the required native click and stable two
  menu surfaces without forcing that extra callback. The REF-only `Stay`
  reprocess callback and disabled-hover close behavior remain previously
  recorded observations rather than part of this fix.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **174 files / 1611 tests**;
  coverage **99.18 / 97.16 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **704/704**; vendor provenance **2/2**;
  core/compat gzip **44997/9704 B**; DAG **437 modules / 1652 dependencies**;
  parity **1034 total / 101 active / 933 mapped-pending**, 0 dirty ledgers /
  0 errors. React17/18/19 pack/matrix, TS4.9/5.9 resolver checks, compat-dist
  smoke, release docs, ESLint, TypeScript and dead-code checks also passed.

## 128. Round-120 sibling dismissal, keyboard re-entry and mount reentrancy

- Leaving a menu layer clears its open child. Vertical focus movement closes a
  stale sibling when the focused item is a submenu parent or navigation leaves
  the open parent; ordinary-item focus retained by a programmatic parent click
  still preserves that parent's child, matching round115.
- Keyboard `ArrowRight` and `Enter` on an already-open ancestor now always
  advance the child generation instead of only focusing the existing layer.
  Returning from `L2` to `L1` and re-entering therefore remounts `L2`, removes
  deeper `Leaf` descendants and emits a fresh callback. REF body-focus and
  duplicate-callback timing in G4/G7/G8/G9 is intentionally not copied.
- Submenu post-process callbacks participate in popup mount-depth accounting.
  If that callback or another root/submenu mount calls
  `showColumnChooser(); hideColumnChooser()`, the close is pending until the
  chooser layout mount finishes, then closes that same request from a
  microtask. Chooser true/false and menu handoff false are therefore paired.
  The §53 rule remains: hide called from the chooser's own initial
  post-process mount callback is ignored.
- `column-menu-round120.spec.ts` adds **10** dual-host cases for sibling
  ArrowDown/leave cleanup, plain pointer leave, ArrowRight/Enter ancestor
  re-entry and chooser reentrancy. Focused verification passed **10/10** new
  tests, **46/46** round44/102/112/114–120 adjacent tests and **62 files /
  454 tests** in column-menu Vitest. `menu-feature.ts` is **350** lines,
  `menu-popup.tsx` **344**, the new spec **170**, and gzip is
  **44997/9704 B**.
- G1b's immediate active-item timing, G4b/G4c body-focus/surface timing,
  RE1/RE2 multi-surface coexistence, RE2 event-source/order and the recorded
  S2 scroll-after-close probe artifact remain outside this fix. OpenGrid's
  single popup surface still emits its own menu false during chooser handoff;
  the repaired guarantee is that this announcement is no longer lost and the
  requested chooser close is not discarded.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **174 files / 1611 tests**;
  coverage **99.18 / 97.16 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **714/714**; vendor provenance **2/2**;
  core/compat gzip **44997/9704 B**; DAG **437 modules / 1652 dependencies**;
  parity **1034 total / 101 active / 933 mapped-pending**, 0 dirty ledgers /
  0 errors. React17/18/19 pack/matrix, TS4.9/5.9 resolver checks, compat-dist
  smoke, release docs, ESLint, TypeScript and dead-code checks also passed.

## 129. Round-121 focused-child leave and deferred request replacement

- Pointer leave clears the hover timer on every layer, but closes that layer's
  child only when keyboard focus is outside a descendant menu layer. Leaving
  focused `A1` therefore preserves the child and its key handler; Escape first
  returns focus to `SubA`, then closes the root and restores the column header.
  Leaving a parent whose focus remains in the ancestor still dismisses its
  stale child, preserving round120 sibling behavior.
- Every new popup request clears `chooserClosePending` during commit. A
  show/hide/show chain no longer lets the first deferred close kill the second
  chooser, and show/hide followed by `showColumnMenu('a')` cannot leak the flag
  into a later unrelated chooser. The round120 same-request deferred close and
  the §53 initial chooser-mount hide suppression are unchanged.
- Menu handoff now also recognizes a menu still present in the announced map.
  A second chooser replacing an unmounted deferred chooser inherits the pending
  handoff. Replacing that deferred chooser with a menu emits the prior menu's
  false announcement before the new menu opens, so `b:true` is not orphaned.
  REF's simultaneous multi-menu surfaces, duplicate transient chooser events
  and replacement event ordering remain outside this single-popup implementation.
- `column-menu-round121.spec.ts` adds **10** dual-host cases for focused-child
  leave/Escape, root and submenu show/hide/show, cross-request replacement and
  double deferred chooser close. Focused verification passed **10/10** new
  tests, **46/46** round44/102/112/114–120 adjacent tests and **62 files /
  454 tests** in column-menu Vitest. Changed-file ESLint passed;
  `menu-feature.ts` is **350** lines, `menu-popup.tsx` **347**, the new spec
  **177**, and size-limit reports **44997/9704 B**.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **174 files / 1611 tests**;
  coverage **99.18 / 97.16 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **724/724**; vendor provenance **2/2**;
  core/compat gzip **44997/9704 B**; DAG **437 modules / 1652 dependencies**;
  parity **1034 total / 101 active / 933 mapped-pending**, 0 dirty ledgers /
  0 errors. React17/18/19 pack/matrix, TS4.9/5.9 resolver checks, compat-dist
  smoke, release docs, ESLint, TypeScript and dead-code checks also passed.

## 130. Round-122 deferred-close identity and replaced-column ownership

- A chooser mount captures the popup `openSequence`. The deferred close checks
  that sequence instead of request object identity, so `updateChooser()` clones
  caused by visibility, pin or other column-state mutations no longer leave the
  dialog stuck open. A genuinely newer `open()` still changes the sequence and
  invalidates the old close; round121 cross-request protection is unchanged.
- When a pointerless contextmenu replacement is itself replaced during mount,
  the stale mount now emits the outgoing replaced column's menu false if that
  column is still announced. Hide-first reentrancy has already removed the
  announcement and therefore does not duplicate it. Chooser replacement keeps
  the established chooser-true/menu-false handoff order.
- `column-menu-round122.spec.ts` adds **12** dual-host cases for mutation after
  show/hide, mutation between show and hide, mutation during chooser mount,
  root-menu reentrancy, and contextmenu replacement by another or the same
  column. Focused verification passed **12/12** new tests, **61/61**
  round44/102/110–121 adjacent tests and **63 files / 471**
  column-menu/engine/compat Vitest. Changed-file ESLint passed;
  `menu-feature.ts` remains **350** lines, `menu-popup.tsx` **347**, the new
  spec **154**, and size-limit reports **44995/9704 B**.
- Full-gate repetition exposed an independent batch-editor navigation bug.
  After Tab from a rich-select editor, opening another cell could reuse a
  disconnected bottom-guard/last-column navigation, horizontally reveal the
  old column and unmount the new editor. A batch host mount now calls
  `basicFocus(node)`, canceling pending restoration and replacing the previous
  navigation with the host's empty-column id, which `focusCell()` ignores.
  `rich-select-navigation-round122.spec.ts` adds a deterministic dual-host
  regression; removing the host call makes the OpenGrid editor count zero.
  The previously failing rich-select case then passed **20/20** repetitions
  with nine workers, and the final focused menu/keyboard/batch/rich-select run
  passed **40/40**.
- F3's all-disabled child pointer-leave difference remains a low-impact
  residual: OG closes that child while REF keeps it, but focus stays on the
  parent and Escape, root close, header restoration and menu false agree.
  REF stacked menus and transient intermediate `a:true` events in R5/R5b are
  also left outside the single-popup implementation.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **174 files / 1611 tests**;
  coverage **99.18 / 97.16 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **737/737**; vendor provenance **2/2**;
  core/compat gzip **44995/9704 B**; DAG **437 modules / 1653 dependencies**;
  parity **1034 total / 101 active / 933 mapped-pending**, 0 dirty ledgers /
  0 errors. React17/18/19 pack/matrix, TS4.9/5.9 resolver checks, compat-dist
  smoke, release docs, ESLint, TypeScript and dead-code checks also passed.

## 131. Round-123 same-button toggle-close focus ownership

- A primary outside pointerdown on the menu's own header button now distinguishes
  the opening origin. Button and API opens have a non-null `eventSource`, so
  their toggle-close marks a gesture close and restores the request's header
  target after unmount. A contextmenu open has `eventSource:null` and retains
  the existing close-and-reopen click behavior; header labels, body cells and
  other outside presses still leave focus to the browser's default action.
- `column-menu-round123.spec.ts` adds **4** dual-host cases covering button and
  API opens, asserting `columnheader:b` after close and the subsequent
  ArrowRight-to-c or Alt+ArrowDown menu path. The unmodified probe5 T1–T4 all
  match after the fix; probe2 P1–P6 and probe4 E2/E4/E5 also match, while E3
  differs only in the recorded REF stacked surfaces.
- Focused menu round121–123 plus keyboard round105–106 run passed **36/36**.
  `menu-popup.tsx` remains **347** lines, `popup-layer.tsx` is **104**, the new
  spec is **45**, and size-limit remains **44995/9704 B** without raising any
  budget.
- The first full-gate run hit only the previously observed round120
  reference-only hover/ArrowDown timing assertion (`Item1` versus `SubB`) after
  the child had already closed. The unchanged case passed **20/20** repetitions
  with nine workers, and the complete gate was rerun rather than modifying the
  test.
- Full `verify:m7`: **PASS** (exit 0) on rerun — Vitest **174 files / 1611
  tests**; coverage **99.18 / 97.16 / 98.85 / 99.18**; product browser
  **139/139**; differential/wire Chromium **741/741**; vendor provenance
  **2/2**; core/compat gzip **44995/9704 B**; DAG **437 modules / 1653
  dependencies**; parity **1034 total / 101 active / 933 mapped-pending**,
  0 dirty ledgers / 0 errors. React17/18/19 pack/matrix, TS4.9/5.9 resolver
  checks, compat-dist smoke, release docs, ESLint, TypeScript and dead-code
  checks also passed.

## 132. Round-124 grouped display runs and full-subtree drag leaves

- Live column projection now splits a group's visible leaves into contiguous
  runs in `visibleOrder()`. The first run keeps the original group id; later
  runs reserve `${group.id}__ogN` ids against the original and generated tree.
  Each run sorts its children by visible leaf rank, so the compiled header
  tree, body cells and keyboard column index all follow public move/order
  state. `getColumnDefs()` still uses the separate effective-definition
  projection and retains original group membership.
- Compat reorder handling resolves source and target in that same projected
  tree. A group move includes hidden leaves from the original definition when
  they belong to the displayed subtree, preserving full-order events and
  later unhide behavior; a split fragment moves only its visible run. The new
  spec covers menu `Move Right`, `moveColumns` and `applyColumnState` for
  `a,c,b,d`/`a,c,d,b`, including header, body and ArrowLeft behavior.
- Unmodified AGY probe3 GM1/GM2/GM3 and S7/S8a/S8b now match; probe2 S1–S6
  and probe4 C1–C3 also match. `column-menu-round124.spec.ts` passed **6/6**,
  and round27 plus round124 passed **12/12** sequentially after the hidden
  leaf correction. `column-projection.ts` is **84** lines, `menu-props.ts`
  **64**, its test **178**, and the new spec **83**.
- The first full gate failed the unchanged round27 nested-group drag case:
  projected visible-only leaves dropped hidden `h` from a whole-group move,
  producing `b,c,a,h` instead of `b,c,h,a`. The case reproduced alone, so it
  was treated as a real regression rather than a load flake. Original hidden
  leaves were restored to group drag IDs and a focused unit regression was
  added without changing round27.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **174 files / 1613 tests**;
  coverage **99.18 / 97.16 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **747/747**; vendor provenance **2/2**;
  core/compat gzip **44995/9704 B**; DAG **437 modules / 1653
  dependencies**; parity **1034 total / 101 active / 933 mapped-pending**,
  0 dirty ledgers / 0 errors. React17/18/19 pack/matrix, TS4.9/5.9 resolver
  checks, compat-dist smoke, release docs, ESLint, TypeScript and dead-code
  checks also passed.

## 133. Round-125 whole-group fragment moves and pin-lane projection

- Dragging any first or generated split fragment now resolves the source back
  to its original definition group and moves all original leaves in current
  store order, including hidden descendants. This supersedes the initial
  fragment-only handling recorded in §132. The drop target remains the displayed
  fragment. When every target leaf belongs to the moving group, the anchor is
  the nearest non-source leaf outside that group; interleaved source/target
  trees use the first target leaf with an `after` drop to reproduce REF's
  boundary placement. Group lane drops may commit even when the group's own
  lane index is unchanged, because its original descendants can still move.
- Display-run ranking now preserves left, center and right lanes separately,
  and a pin-lane change starts a new run. Adjacent center leaves therefore stay
  in one group after an interleaving column is pinned elsewhere, while a group
  spanning panes is split into single-pane fragments that retain a center drag
  lane. After a real whole-group move to an unpinned target, pinned leftovers
  from a mixed-pin source are unpinned with the existing `uiColumnMoved` pin
  batch, matching REF's final order and pane state.
- Explicit reactive `columnDefs` commits adopt the new definition order for
  surviving columns and bump the store when that order changes. Default-only
  definition commits continue preserving the user's drag order. The new
  `column-menu-round125.spec.ts` adds **14** dual-host cases for first/later
  fragments, hidden leaves, pin-lane keyboard navigation and dragging,
  cross-pane unpinning, interleaved moves and moved events, and flat/grouped
  definition updates. Focused runs passed **51/51** adjacent browser cases and
  **63 files / 475 tests** in column-menu/order Vitest; `create-feature` also
  has a dedicated default-only versus explicit-definition commit regression.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **174 files / 1618 tests**;
  coverage **99.18 / 97.16 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **761/761**; vendor provenance **2/2**;
  core/compat gzip **44999/9704 B**. React17/18/19 pack/matrix, TS4.9/5.9
  resolver checks, compat-dist smoke, release docs, ESLint, TypeScript, DAG,
  parity-ledger and dead-code checks also passed without raising either budget.

## 134. Round-126 definition events, generated-id uniqueness and cross-parent drops

- Same-group fragment drops now scan beyond both boundaries of the moving set,
  reversing the anchor side when necessary. Before/after drops whose target
  lies inside a split source span use the first target leaf's `after` boundary.
  Pin reconciliation derives a uniform target pane for left/right/center
  targets, emits the `uiColumnDragged` pin batch before movement and orders
  hidden mismatched leaves last. A drop into only one displayed fragment of a
  pinned original group can therefore complete pin unification without a
  redundant full-order move, matching G3C/G3D and wide/right-pin variants.
- Automatic group ids now avoid every explicit and already allocated id with
  `_1`/`_2` suffixes while preserving the original nested-leaf prefixes.
  Core order nodes use pin bitmasks and derive group edges from their current
  children. Same-depth, single-pane nodes may move across parents in the same
  pin lane; temporary parent-child relocation only builds the flattened id
  sequence and is immediately restored, allowing nested split fragments to
  reunite without changing public definition membership.
- `orderDirty` survives default-only syncs and clears only when explicit
  definition order is adopted. Explicit reorder/insert/remove commits compare
  only surviving common columns and emit their reduced moved-id sequence
  before `columnEverythingChanged`. `scripts/build-package.mjs` now performs
  three deterministic terser passes with chained source maps, offsetting the
  added core bytes without changing either size budget.
- The new `column-menu-round126.spec.ts` adds **6 scenarios × 2 hosts = 12**
  cases for both edge directions, pinned partial targets, generated-id
  collision plus leaf dragging, reset moved events after default-only commits,
  surviving ids after definition replacement, and nested cross-parent reunite
  with hidden leaves. All **12/12** passed. Unmodified round126 probes match
  except ID1's previously classified live mid-drag swap/threshold geometry;
  adjacent D2b/D3/D4 outputs are unchanged from their prior passing state.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **174 files / 1623 tests**;
  coverage **99.18 / 97.18 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **773/773**; vendor provenance **2/2**;
  core/compat gzip **44991/9688 B**. React17/18/19 pack/matrix, TS4.9/5.9
  resolver checks, source-map/build, compat-dist smoke, release docs, ESLint,
  TypeScript, DAG, parity-ledger and dead-code checks also passed.

## 135. Round-127 generated leaf ids, hidden pin targets and singleton drags

- Automatic group collision ids now use `${childPrefix}__groupN` and no longer
  consume the leaf `_1`/`_2` allocation sequence. Repeated fields therefore
  retain the seeder/store ids used by the live header tree, and hide/unhide
  followed by dragging the duplicate leaf works through the real pointer path.
  The strengthened columns regression checks definition ids, seeded leaf ids
  and uniqueness together.
- Pinned reconciliation distinguishes a target with hidden same-pane leaves
  from an original group that actually spans pin panes. Hidden mismatched
  leaves no longer trigger the partial-pinned order suppression by themselves.
  A uniformly pinned complete target, including hidden descendants, supplies
  the ordering anchor, so unhiding after the drop exposes REF's complete-leaf
  order. The existing mixed-pin partial-target behavior remains intact.
- Nested singleton fragments, leaves and only-child groups are movable while
  root lanes still require more than one node. Cross-parent leaf placement now
  permits unequal depths when both nodes are leaves in the same single pin
  pane, and root drops use the root children array. The original ancestor
  convergence remains for group-to-group placement; keyboard placement was
  not broadened.
- An `after` drop with a center+right source retains the first-target `after`
  anchor when the source also contains a center or left leaf. The previous
  `before` rewrite is limited to sources without those leaves, fixing both the
  adjacent no-op and the far-target insertion position.
- The new `column-menu-round127.spec.ts` adds **8 scenarios × 2 hosts = 16**
  cases for duplicate-field ids, singleton fragments/leaves/groups, unequal
  depths and root crossings, hidden pinned targets, and adjacent/far mixed-pin
  sources. Together with round126 it passed **28/28** focused browser cases.
  Directly affected Vitest files passed **71/71**, with the wider five-file
  selection at **108/108**. Unmodified AGY probes D1A–D1E and the clean ID1,
  hidden-pin, far-move and chooser confirmations match. Probe2's complete JSON
  still includes its broad group-header/menu-button serializer difference;
  ID1/ID2 state, displayed columns, hide/drag behavior and moved events agree,
  so no product change was made for that probe artifact.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **174 files / 1626 tests**;
  coverage **99.18 / 97.15 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **789/789**; vendor provenance **2/2**;
  core/compat gzip **45000/9688 B**, without raising either budget.
  React17/18/19 pack/matrix, TS4.9/5.9 resolver checks, source-map/build,
  compat-dist smoke, release docs, ESLint, TypeScript, DAG, parity-ledger and
  dead-code checks also passed.

## 136. Round-128 depth anchors, intact unpinned targets and definition APIs

- Leaf sources no longer climb indiscriminately to a deeper target's ancestor.
  At the outer edge of a deeper target group, direction still selects the group
  boundary: rightward source-to-target motion can promote the last leaf's group,
  and leftward motion can promote the first leaf's group. Same-depth targets and
  reverse-direction drags keep the leaf anchor, avoiding both shallow-to-deep
  no-ops and the U4 group-boundary regression. Root leaves may cross into
  grouped leaves. Cross-parent moves temporarily relocate the actual nodes and
  restore them after producing the complete flat id sequence.
- Complete-target pin ordering now covers the center lane as well as left and
  right. It applies only when all complete target leaves share the displayed
  target pin and every non-hidden complete leaf belongs to the displayed target
  fragment. Thus an intact unpinned group with a hidden leaf remains contiguous
  after a drag and later unhide, while an already-split target still orders
  against its displayed fragment.
- `getColumns()` now returns definition-order leaf refs, distinct from
  `getAllGridColumns()`, which retains current moved/order state. The menu
  anchor observer disconnects immediately on a disconnected header before its
  detach callback, so a later unhide mutation cannot dismiss the reopened or
  still-announced menu through a stale observer.
- The new `column-menu-round128.spec.ts` adds **5 scenarios × 2 hosts = 10**
  cases for sequential depth anchors, same-depth protection, intact hidden
  unpinned targets, definition-versus-grid order, and hide/unhide menu survival.
  Seven adjacent Vitest files passed **112/112**; round126–128 browser regressions
  passed **38/38**. Unmodified probes U1/U2/U3a/U3b/U4, C1/C2/S1/S2 and GC1/HM1
  all report `MATCH`. RE3's later removal close remains the recorded OM3/§27
  residual after the hide/unhide phase now agrees.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **174 files / 1628 tests**;
  coverage **99.18 / 97.19 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **799/799**; vendor provenance **2/2**;
  core/compat gzip **44995/9688 B**, without raising either budget.
  React17/18/19 pack/matrix, TS4.9/5.9 resolver checks, source-map/build,
  compat-dist smoke, release docs, ESLint, TypeScript, DAG, parity-ledger and
  dead-code checks also passed.

## 137. Round-129 wide edge direction and intact hidden target groups

- A leaf source that promotes a hovered outer-edge leaf to a deeper group now
  chooses before/after from the source and hovered leaf display order. The
  promoted group's midpoint is still used for group sources and unpromoted
  targets, so a wide first or last leaf no longer causes a silent no-op or a
  jump to the opposite side of the group.
- Same-depth leaf drops onto the first or last projected child of a group can
  expand the ordering anchor to the complete original group. Expansion requires
  no source/target overlap, a uniform target pin and equality between the
  group's non-hidden leaves and its projected fragment. Hidden leading or
  trailing leaves therefore stay contiguous with an intact group, while an
  already-split fragment or a source inside that group keeps the prior behavior.
- The new `column-menu-round129.spec.ts` adds **3 scenarios × 2 hosts = 6**
  cases for wide trailing/leading edges and bidirectional hidden-group integrity
  followed by unhide. Seven adjacent Vitest files passed **112/112**, and
  round126–129 browser regressions passed **44/44**. Unmodified probes E1–E4,
  H1A/H1B/H2 and the round128 U/C/S/GC/HM controls all report `MATCH`.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **174 files / 1628 tests**;
  coverage **99.18 / 97.19 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **805/805**; vendor provenance **2/2**;
  core/compat gzip **45000/9688 B**, without raising either budget.
  React17/18/19 pack/matrix, TS4.9/5.9 resolver checks, source-map/build,
  compat-dist smoke, release docs, ESLint, TypeScript, DAG, parity-ledger and
  dead-code checks also passed.

## 138. Round-130 nested hidden edges and group-source direction

- Promoted targets now use source/display-order direction for group sources as
  well as leaf sources. A wide outer leaf therefore produces the same after or
  before placement for a multi-leaf dragged group, without the adjacent no-op
  or non-adjacent opposite-side jump caused by the target-group midpoint.
- Deep edge climbing compares each parent's outer leaf with the original hit
  leaf, allowing repeated climbs through nested groups. The compat ordering seam
  also finds every original ancestor whose first or last non-hidden leaf is the
  displayed edge leaf and whose complete subtree has a uniform target pin and
  no source overlap. Contiguous hidden leaves beyond that edge extend the drop
  anchor even when visible fragments of the original group were already split.
  Interior hidden siblings, flat hidden neighbors, mixed-pin boundaries and
  moves within the source group remain outside this expansion.
- The new `column-menu-round130.spec.ts` adds **4 scenarios × 2 hosts = 8**
  cases for same-depth two-level groups, three-level deep groups, split-group
  leading/trailing hidden edges and bidirectional group-source wide leaves.
  Seven adjacent Vitest files passed **112/112**, and the new browser file passed
  **8/8**. Unmodified round130 N1–N4, G1–G3 and SP1/FM1 probes report `MATCH`;
  round129 E1–E4/H1A/H1B/H2 and round128 U/C/S/GC/HM controls also remain
  `MATCH`. GD1's interior-leaf group splitting stays the recorded structural
  drag-model boundary, and the live swap-threshold residual is unchanged.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **174 files / 1628 tests**;
  coverage **99.18 / 97.19 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **813/813**; vendor provenance **2/2**;
  core/compat gzip **44995/9688 B**, without raising either budget.
  React17/18/19 pack/matrix, TS4.9/5.9 resolver checks, source-map/build,
  compat-dist smoke, release docs, ESLint, TypeScript, DAG, parity-ledger and
  dead-code checks also passed.

## 139. Round-131 displaced hidden leaves and mixed-pin ancestors

- Compat ordering no longer seeds a drop anchor with every original leaf of an
  intact target group. It starts from the displayed target leaves and extends
  only through contiguous hidden leaves in current full order. A hidden leaf
  moved beyond unrelated visible columns therefore cannot make the drop leap
  over those columns; leaf and whole-group sources retain the same boundary.
- Ancestor hidden-edge admission no longer requires the complete subtree to
  share the target pin. The first/last visible leaf in current order must still
  be the displayed edge leaf and the ancestor must not overlap the source.
  Hidden siblings pinned to another lane can join the contiguous outer hidden
  run, while a visible sibling beyond the edge still stops expansion.
- The new `column-menu-round131.spec.ts` adds **3 scenarios × 2 hosts = 6**
  cases for displaced leading/trailing hidden leaves with leaf and group
  sources, hidden/visible differently pinned siblings, and contiguous hidden
  leaves with mixed pins, including final `columnMoved.toIndex` assertions.
  Seven adjacent Vitest files passed **112/112**, and the new browser file
  passed **6/6**. Unmodified DH1/MP1/IR1 and MP2/NS1 probes report `MATCH`;
  round130 N1–N4/G1–G3/SP1/FM1, round129 E/H and round128 U/C/S/GC/HM controls
  remain `MATCH`. GD1's interior-leaf group splitting remains the recorded
  structural boundary.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **174 files / 1628 tests**;
  coverage **99.18 / 97.19 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **819/819**; vendor provenance **2/2**;
  core/compat gzip **44995/9688 B**, without raising either budget.
  React17/18/19 pack/matrix, TS4.9/5.9 resolver checks, source-map/build,
  compat-dist smoke, release docs, ESLint, TypeScript, DAG, parity-ledger and
  dead-code checks also passed.

## 140. Round-132 pointer-aware mixed-pin after drops

- Pointer placements now carry the final hit offset within the promoted target.
  The offset is refreshed on every pointer update even when target and side do
  not change; drag-preview state still updates only when target or side changes,
  and keyboard placements retain their original two-field shape. The same offset
  drives the unpromoted leaf midpoint comparison.
- Compat's first-leaf pin-shift rewrite applies only while the pointer, adjusted
  by visible mismatched source-leaf widths, remains within the first target leaf.
  Equal-width two-leaf live-shift cases keep their previous anchor, while drops
  beyond a three-leaf target or a wide two-leaf target preserve the complete
  target group. Direct ordering callers without pointer offset retain the old
  fallback.
- The new `column-menu-round132.spec.ts` adds **3 scenarios × 2 hosts = 6**
  cases for three-leaf center and left targets and a wide two-leaf center target,
  asserting state, displayed order, original definitions and final moved index.
  The new browser file passed **6/6**, round131 passed **6/6**, and the two
  round127 mixed center-right controls passed. `column-order` and `menu-props`
  Vitest files passed **35/35**. Unmodified WT1 caseA/B/C and FM3 report `MATCH`;
  PM1 c1/c4/c5/c8 remain `MATCH`, while c2/c3/c6/c7 and SF1 A/C remain the
  recorded live mid-drag coordinate-shift residual.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **174 files / 1628 tests**;
  coverage **99.18 / 97.19 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **825/825**; vendor provenance **2/2**;
  core/compat gzip **44993/9688 B**, without raising either budget.
  React17/18/19 pack/matrix, TS4.9/5.9 resolver checks, source-map/build,
  compat-dist smoke, release docs, ESLint, TypeScript, DAG, parity-ledger and
  dead-code checks also passed.

## 141. Round-133 lockPinned leaves in mixed-pin group drags

- Compat drag reconciliation now excludes an original-source leaf from pin
  conversion, source-pin inference and the UI move when it is outside the target
  lane and its seed is not pinnable. Same-lane locked leaves and unlocked leaves
  in other lanes still participate, including hidden leaves and the unlocked
  right sibling in a three-pane source. This prevents spurious `columnPinned`
  events and keeps pin-locked leaves in their original lane.
- Group projection evaluates descendant drag locks relative to each displayed
  fragment's pin lane. A `draggable: false` leaf in another lane no longer locks
  the fragment when `lockPinned: true` excludes it from that drag; same-lane
  hidden/split locks and cross-lane locks without `lockPinned` retain the
  conservative behavior. State stubs without seed metadata also retain that
  fallback.
- The new `column-menu-round133.spec.ts` adds **7 scenarios × 2 hosts = 14**
  cases covering center/left/right targets, hidden and three-pane sources,
  no-spurious-pin event assertions, final moved indices, state, displayed order
  and original definitions. Four new Vitest cases cover the filtering and
  projection branches; eight focused files passed **116/116**. The new browser
  file passed **14/14**, round127/131/132 controls passed **28/28**, and all six
  LP1 plus LF2 B/F/G cases now report `MATCH`. PC1 A–E and LF1 A/B controls
  remain `MATCH`; LF2 A/C and LF1 C remain the recorded non-defect observation
  for cross-lane `suppressMovable` without `lockPinned`.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **175 files / 1632 tests**;
  coverage **99.18 / 97.19 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **839/839**; vendor provenance **2/2**;
  core/compat gzip **44993/9688 B**, without raising either budget.
  React17/18/19 pack/matrix, TS4.9/5.9 resolver checks, source-map/build,
  compat-dist smoke, release docs, ESLint, TypeScript, DAG, parity-ledger and
  dead-code checks also passed.

## 142. Round-134 pointer direction during leaf drops

- Main-session replay did not support treating the reported ST_clean cases as
  stationary no-ops. With the normal stepped pointer path, AG Grid moves a leaf
  dragged from the right to the left of the target even when the pointer is in
  the target's right half; dragging from left to right analogously keeps the
  target's after side even in its left half. This holds across parents, in the
  same parent, across visible siblings, and beside hidden or other-pin leaves.
- Pointer placement therefore uses source/target display order for both hit
  leaves and promoted group targets. The final hit offset remains in the
  placement for compat's mixed-pin width heuristic, and keyboard placements
  still use their explicit arrow direction. Normalizing the side before
  `canPlace` also lets same-parent leaves produce a real move instead of
  hitting the old `from === to` suppression; no stationary-drop special case
  or hidden-order early return was added in compat.
- The new `column-menu-round134.spec.ts` adds **9 scenarios × 2 hosts = 18**
  cases for right/left pins, intervening pinned and hidden columns, forward
  and backward swaps, same-parent hidden siblings, and nonadjacent same- and
  cross-parent targets. State, displayed order, moved columns/final index and
  post-unhide order are asserted. Eight focused Vitest files passed
  **116/116**; round127/131/132/133 controls passed **42/42**.
- The main pointer matrix matched **50/50** scenario/ratio pairs, including an
  isolated full NF layout with `applyColumnState`, viewport 1000 and horizontal
  scroll at the end. Unmodified probe4 ST_clean A–E and probe5 both stationary
  controls plus RC2 now report `MATCH`; probe4 ID5 s3/s4 also match after the
  direction correction, and LP2 A–D remain `MATCH`. NF1's earlier s3 mixed-pin
  group residual still cascades through s4–s7 and its post-s3 s6b state is not
  claimed as independently fixed; a fresh full-layout s6 setup matches.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **175 files / 1632 tests**;
  coverage **99.18 / 97.19 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **857/857**; vendor provenance **2/2**;
  core/compat gzip **44978/9688 B**, without raising either budget.
  React17/18/19 pack/matrix, TS4.9/5.9 resolver checks, source-map/build,
  compat-dist smoke, release docs, ESLint, TypeScript, DAG, parity-ledger and
  dead-code checks also passed.

## 143. Round-135 straddle direction, hit leaf and hidden target edges

- A split source with original leaves on both sides of the target no longer
  always drops after the first target leaf. Compat reverses the original drag
  side: forward `after` becomes `before`, backward `before` becomes `after`.
  The anchor is the leaf actually hit by the pointer, resolved from `at`
  against effective displayed widths; keyboard and legacy calls fall back to
  the first leaf. This preserves intact two- and three-leaf target groups and
  also fixes the one-leaf flat-target direction.
- For the backward compensating `after` placement only, contiguous hidden
  leaves from the target's original-definition edge set are absorbed after
  the hit leaf in full store order. Forward `before` does not absorb hidden
  leaves before the anchor, and an unrelated hidden flat column is not moved.
- The new `column-menu-round135.spec.ts` adds **10 scenarios × 2 hosts = 20**
  cases for flat and grouped targets, forward/backward straddles, wide middle
  and last leaves, multi-leaf sources, hidden before-first and after-interior
  edges, and an unrelated hidden-leaf control. State, displayed order, moved
  columns/final index and post-unhide order are asserted. The new file passed
  **20/20**, round125/127/131/132/133/134 controls passed **74/74**, and eight
  focused Vitest files passed **116/116**.
- Unmodified AGY probe1 cases MPB1 A–D, SD1 A–C, NS2 A/B and DR1 A matched
  **10/10**; probe2 SD2 matched **6/6** and NF2 s0–s5, s6a/s6b and s7a/s7b
  matched. The main extended straddle matrix matched **13/13**, including
  hidden source, unequal widths and hidden leaves around interior/last target
  positions. NF1 s3 is not a new product difference: its 1000px target is
  obscured by the right-pinned pane, while the existing 1400px replay matches.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **175 files / 1632 tests**;
  coverage **99.18 / 97.19 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **877/877**; vendor provenance **2/2**;
  core/compat gzip **44978/9688 B**, without raising either budget.
  React17/18/19 pack/matrix, TS4.9/5.9 resolver checks, source-map/build,
  compat-dist smoke, release docs, ESLint, TypeScript, DAG, parity-ledger and
  dead-code checks also passed.

## 144. Round-136 subgroup depth and straddle hidden right edges

- Core pointer ordering now allows a nested group source to cross onto a
  shallower leaf target. The previous unequal-depth exception required a leaf
  source and silently blocked depth-1/2 subgroups over root flat columns or
  shallower grouped leaves. Group-to-group crosses still require equal depth,
  and existing leaf-to-deeper-group climbing is unchanged. A unit assertion
  covers the full emitted tree for a subgroup-to-root-flat move.
- Compat's mixed-pin first-leaf live-shift rewrite now runs only when the
  compensated drop side is `after`. A forward straddle flipped to `before`
  keeps its hit-leaf anchor instead of being overwritten into an after-drop
  that split the target group.
- Backward straddles with another displayed leaf after the actual hit now
  anchor before that next visible leaf, preserving all full-order hidden
  columns between them without claiming those hidden leaves as target members.
  If the hit is the last visible leaf of its target fragment, compat separately
  scans that hit leaf's ancestors for a current right-edge boundary and adds
  eligible hidden descendants to the forward absorption set. This covers
  previously split and three-level nested targets while retaining the
  source-overlap and unrelated-flat-hidden controls.
- The new `column-menu-round136.spec.ts` adds **11 scenarios × 2 hosts = 22**
  cases for forward/backward and pinned subgroup crosses, depth-2 sources,
  right/wide/left mixed-pin straddles, split/nested right hidden edges,
  interior hits and an unrelated hidden flat column. State, displayed order,
  moved columns/final index and post-unhide order are asserted. The new file
  passed **22/22**, neighboring round125/127/128/129/130/131/134/135 controls
  passed **98/98**, and eight focused Vitest files passed **116/116**.
- All unmodified AGY probe1/2/3 scenarios and controls matched after the fix,
  including reactive re-parent/remove/reinsert, colliding fragment ids and
  public state-width/`getColumnDef` checks. Prior hidden/straddle diagnostics
  also remain matched; RC3 retains its documented submenu serialization-count
  difference rather than a final state/focus/event mismatch.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **175 files / 1632 tests**;
  coverage **99.18 / 97.19 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **899/899**; vendor provenance **2/2**;
  core/compat gzip **44979/9688 B**, without raising either budget.
  React17/18/19 pack/matrix, TS4.9/5.9 resolver checks, source-map/build,
  compat-dist smoke, release docs, ESLint, TypeScript, DAG, parity-ledger and
  dead-code checks also passed.

## 145. Round-137 direction-adjacent straddle anchors and separate hidden sets

- Backward right-edge hidden admission no longer reuses the first visible
  leaf's left-edge set. A distinct set contains only hidden descendants of
  ancestors whose current visible right edge is the actual hit leaf. This
  prevents a later split fragment's displaced hidden leaves from moving across
  the source while preserving a nested subgroup's own eligible hidden leaf.
- Forward straddles onto a non-first visible target now anchor after the
  previous displayed leaf, symmetric to the backward next-leaf rule. Hidden
  same-group, nested-subgroup, multiple consecutive and unrelated flat columns
  between the previous and hit leaves stay on the hit side. The compensated
  drop remains `after`, allowing the existing mixed-pin first-leaf width
  rewrite when its threshold applies; first-leaf forward behavior is unchanged.
- The new `column-menu-round137.spec.ts` adds **8 scenarios × 2 hosts = 16**
  cases for split-target pollution, nested parent/subgroup hidden membership,
  forward interior hits, unrelated and multiple hidden leaves, and two
  mixed-pin width thresholds. State, displayed order, moved columns/final index
  and post-unhide order are asserted. The new file passed **16/16**, prior
  round125/127/128/129/130/131/134/135/136 controls passed **120/120**, eight
  focused Vitest files passed **116/116**, and the main extended straddle
  matrix matched **13/13**.
- Unmodified AGY probe1/2 actionable scenarios all matched after the fix, as
  did probe3's mixed-pin control, reactive menu/re-parent/remove/reinsert/reset
  chain, colliding group-id fragment drag and public pin/order/sort API checks.
  The deeper-group subgroup chain still differs only at its recorded GD1
  splitting steps and converges at the later root-flat drop.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **175 files / 1632 tests**;
  coverage **99.18 / 97.19 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **915/915**; vendor provenance **2/2**;
  core/compat gzip **44979/9688 B**, without raising either budget.
  React17/18/19 pack/matrix, TS4.9/5.9 resolver checks, source-map/build,
  compat-dist smoke, release docs, ESLint, TypeScript, DAG, parity-ledger and
  dead-code checks also passed.

## 146. Round-138 visible-source straddles and shared hidden-edge expansion

- Straddle detection now considers only source leaves currently visible in
  the affected grid lane. Hidden source leaves still belong to the complete
  source set passed to `applyUiOrder()` and move with their group, but they no
  longer create a false source index on the opposite side of the target. This
  restores first/later-target drops and mixed-pin conversion without losing
  hidden source columns.
- Outer target edges, backward hit anchors and direction-adjacent anchors now
  share `expandHiddenEdge()`. For an eligible non-source-overlapping ancestor
  whose current visible boundary is the selected leaf, it collects hidden
  descendants and walks only contiguous ids in full store order. Consequently
  a backward next-leaf or forward previous-leaf anchor carries its own
  subgroup's hidden edge in the drop direction; unrelated flat hidden columns
  and displaced leaves elsewhere in the order remain excluded.
- The new `column-menu-round138.spec.ts` adds **12 scenarios × 2 hosts = 24**
  cases for hidden forward/backward sources, right-pinned and center-to-left
  conversion, first and later targets, nested subgroup edges in both
  directions, multiple hidden leaves and an unrelated hidden control. State,
  displayed order, moved columns/final index and post-unhide state/displayed
  order are asserted. The new file passed **24/24**, prior
  round125/127/128/129/130/131/134/135/136/137 controls passed **136/136**,
  eight focused Vitest files passed **116/116**, and the main extended
  straddle matrix matched **13/13**.
- Unmodified AGY probe1 matched **8/8** after the fix. Probe2's six actionable
  H2A/H3C–H3G scenarios matched; H1A_ctrl/H1D retain the recorded GD1
  interior-leaf target splitting boundary rather than the old hidden-source
  no-op. Probe3 MD1/RC6/FM9 matched; ID9 differs only by OpenGrid's additional
  empty `headerIds.dupes` serializer field, with matching ids, state,
  displayed columns, definitions and events.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **175 files / 1632 tests**;
  coverage **99.18 / 97.18 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **939/939**; vendor provenance **2/2**;
  core/compat gzip **44979/9688 B**, without raising either budget.
  React17/18/19 pack/matrix, TS4.9/5.9 resolver checks, source-map/build,
  compat-dist smoke, release docs, ESLint, TypeScript, DAG, parity-ledger and
  dead-code checks also passed.

## 147. Round-139 raw/displayed stable straddle and actual-hit mixed-pin anchors

- Straddle detection now requires each visible source leaf to be outside the
  target on the same side in both full store order and pre-conversion displayed
  lane order. Cross-pin leaves whose displayed side changes no longer create a
  false raw-order straddle, while a genuine bilateral source still uses the
  existing adjacent or hit-leaf anchor. Hidden source leaves remain in the
  complete moved set but do not contribute side indexes.
- Mixed-pin pointer drops distinguish first-leaf live-shift compensation from
  actual-hit insertion. Left-plus-center sources, non-last leaf hits and raw
  bilateral sources retain the actual hit anchor; right-pinned sources hitting
  the last target leaf keep the established first-leaf rewrite. This preserves
  round127's adjacent/far center-target ordering and round132's wide-target
  controls. Pointer-only left-center rewriting does not alter keyless or
  programmatic placements without `at`.
- First-leaf rewrite ids pass through `expandHiddenEdge()`. The direct backward
  hit path may also absorb a contiguous unrelated flat hidden predecessor only
  at that actual-hit boundary; ordinary straddle and direction-adjacent anchors
  still exclude unrelated hidden columns.
- The new `column-menu-round139.spec.ts` adds **12 scenarios × 2 hosts = 24**
  cases for cross-lane side changes, later forward/backward hits, false
  center/left and center/right straddles, left-plus-center conversion, hidden
  source and target edges, three-leaf targets and an unrelated hidden
  predecessor. Raw state, displayed order, moved ids/final index and
  post-unhide state/displayed order are asserted. The new file passed **24/24**.
  A final focused round127/132/135/137/139 run passed **82/82** after correcting
  two round127 regressions found by the round125–134 sweep, and eight focused
  Vitest files passed **116/116**.
- Unmodified AGY probe1 and probe2 each matched **10/10** after the final
  adjustment. Probe4's M4 drag and RC7 menu-open confirmation matched; RC7
  probe3's earlier `menuOpen:false` was a selector miss. The main lane and
  hidden-edge followup matched **11/11**, including left/right hits at 0.1/0.5/
  0.9, three-leaf c/d hits and unrelated hidden-column unhide order.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **175 files / 1632 tests**;
  coverage **99.18 / 97.19 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **963/963**; vendor provenance **2/2**;
  core/compat gzip **44979/9688 B**, without raising either budget.
  React17/18/19 pack/matrix, TS4.9/5.9 resolver checks, source-map/build,
  compat-dist smoke, release docs, ESLint, TypeScript, DAG, parity-ledger and
  dead-code checks also passed.

## 148. Round-140 displayed straddles and scoped unrelated hidden absorption

- Straddle detection now uses displayed lane order by default rather than
  requiring raw and displayed side agreement for every pointer placement.
  This restores genuine displayed-only sources whose raw store positions do
  not straddle the target, while hidden source leaves still do not contribute
  side indexes and still move with their complete source group.
- Raw pairing remains in force for placements without pointer `at`, for sources
  filtered by pinned/drag eligibility, and for an after-last-leaf hit at or
  beyond `hitStart + convertedWidth`. The last condition preserves the r132
  intact-target control at the observed equality boundary: `at=300`,
  `hitStart=240`, `convertedWidth=60`. Below that boundary, S2C retains its
  compensated `c:after` anchor (`at=250`, `hitStart=200`,
  `convertedWidth=100`). These are offset calculations, not layout-id cases.
- A displayed straddle followed by the reverse-side anchor rewrite is not
  overwritten by the mixed-pin first-leaf compensation on a backward non-last
  hit. Direct-hit hidden expansion absorbs a contiguous unrelated flat
  predecessor only for the backward first/last boundary with a raw straddle;
  ordinary interior and non-raw hits leave unrelated hidden columns in place.
- The new `column-menu-round140.spec.ts` adds **11 scenarios × 2 hosts = 22**
  cases for displayed-only forward/backward straddles, left and right targets,
  no-op compensated anchors, unrelated hidden predecessors, post-unhide order
  and the converted-width equality boundary. Raw state, displayed order and
  moved ids/final index are asserted. Historical round127/132/135/137/138/139
  browser specs passed **106/106**, and eight focused Vitest files passed
  **116/116**.
- Unmodified AGY round140 probe2/3/4 matched **11/11**, **5/5** and **3/3**.
  Probe1 retained eight matches; its remaining four differences are the
  previously recorded S4B live mid-drag coordinate shift and S5A/S5B/S5C Core
  pure cross-pane pointer-drag boundary. Round139 probe1/probe2 matched
  **10/10** each and the main lane follow-up matched **11/11**. RC7 probe3's
  menu-open difference remains the documented selector miss, confirmed by
  round139 probe4's role-based check.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **175 files / 1632 tests**;
  coverage **99.18 / 97.19 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **985/985**; vendor provenance **2/2**;
  core/compat gzip **44979/9688 B**, without raising either budget.
  React17/18/19 pack/matrix, TS4.9/5.9 resolver checks, source-map/build,
  compat-dist smoke, release docs, ESLint, TypeScript, DAG, parity-ledger and
  dead-code checks also passed.

## 149. Round-141 filtered lockPinned sources retain displayed straddle semantics

- Source eligibility filtering for a cross-lane `lockPinned: true` sibling no
  longer forces raw-paired straddle detection. The remaining movable/pinnable
  leaves use the same displayed-order rule as other sources; programmatic
  placement without `at` and after-last hits at or beyond
  `hitStart + convertedWidth` still retain raw pairing. Thus an unrelated
  locked sibling can stay pinned and outside the moved set without disabling
  compensation for the eligible source leaves.
- The three-pane lockPinned unit at `at=400` has 160px default widths and lies
  below its `320+160` far-last boundary. Its old whole-target `e:after` order
  encoded the behavior disproved by the new official A8 sequence; the test now
  expects the REF-confirmed compensated `d:after` order while retaining the
  assertions that `m1` stays left-pinned, `m3` unpins and both unlocked
  siblings move. No assertion was removed or weakened.
- The new `column-menu-round141.spec.ts` adds **8 scenarios × 2 hosts = 16**
  cases across center, left and right targets, forward/backward drags, no-op
  compensation, three-leaf targets, subgroup hidden-edge unhide order and the
  three-pane below-far-last geometry. Raw state, displayed order and moved
  ids/final index are asserted. Round133+140 browser controls passed **36/36**,
  and eight focused Vitest files passed **116/116**.
- Unmodified AGY round141 probe2 and probe4 matched all **8/8** and **3/3**
  reported scenarios. Probe1's A1–A4 and threshold controls matched; only the
  already recorded B2b live mid-drag coordinate-shift residual remained.
  Probe3's A5/A6/F1/RC9/ID12 all matched before its unchanged trailing menu
  locator timed out; FM12 in probe4 matched. No AGY probe was edited.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **175 files / 1632 tests**;
  coverage **99.18 / 97.19 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **1001/1001**; vendor provenance **2/2**;
  core/compat gzip **44979/9688 B**, without raising either budget.
  React17/18/19 pack/matrix, TS4.9/5.9 resolver checks, source-map/build,
  compat-dist smoke, release docs, ESLint, TypeScript, DAG, parity-ledger and
  dead-code checks also passed.

## 150. Round-142 converted width excludes already-leading left-pinned leaves

- Mixed-pin `convertedWidth` no longer counts an unpinned source leaf whose
  displayed and raw positions are both before a center target. Such a left
  pinned leaf was already left of the target before conversion and contributes
  no rightward shift. Counting its width inflated both `withinFirst` and
  `farLastHit`, producing `b:after`/`toIndex:1` where REF retains `c:after` or
  the complete target after the corrected offset.
- The filter applies only to center targets. Left/right pinned targets retain
  all visible mismatched widths, and a center source leaf at or beyond the raw
  target start remains counted even when it was already after the target in raw
  order. The latter preserves round137's two-right-source-leaf later-hit rewrite;
  an earlier stricter right-to-left-only filter failed that historical case and
  was corrected before the final gate.
- The new `column-menu-round142.spec.ts` adds **7 scenarios × 2 hosts = 14**
  cases: below/at the right-source far-last boundary, wide right-source
  below/above the first-leaf boundary, nested subgroup hidden edges and unhide
  order, a two-leaf center target, and the left-pinned `SW8` control. Raw state,
  displayed order and moved ids/final index are asserted. Round137+142 browser
  controls passed **30/30**, and eight focused Vitest files passed **116/116**.
- Unmodified AGY round142 probe2 and probe4 matched **9/9** and **5/5**.
  Probe3 matched all shift controls and FM13; its RC10/ID13 differences are the
  documented probe selectors and both clean probe4 variants matched. Probe1
  matched eight scenarios; HM3 remains the recorded pure cross-pane boundary
  and HM4 its token parser artifact. No AGY probe was edited.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **175 files / 1632 tests**;
  coverage **99.18 / 97.19 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **1015/1015**; vendor provenance **2/2**;
  core/compat gzip **44979/9688 B**, without raising either budget.
  React17/18/19 pack/matrix, TS4.9/5.9 resolver checks, source-map/build,
  compat-dist smoke, release docs, ESLint, TypeScript, DAG, parity-ledger and
  dead-code checks also passed.

## 151. Round-143 raw-straddle far-last thresholds and animation-settle control

- Center-target `convertedWidth` no longer counts a left-pinned source leaf
  merely because its raw order is at or after the target's first raw index.
  Only visible mismatched leaves displayed after the first target leaf qualify;
  the raw-order disjunction had counted already-leading left pins and inflated
  both first-leaf and far-last thresholds. Pinned targets retain all visible
  mismatched widths, and raw-after right-pinned leaves still count through
  displayed order, preserving round137 and round142 controls.
- For a raw straddle, center-target far-last width now includes every visible
  source leaf displayed after the last target, including unpinned trailing
  leaves absent from `mismatched`. At or beyond that threshold the expanded
  target stays intact with `after` placement and skips both compensated
  adjacent/anchor selection and the mixed hit-anchor rewrite. The trailing
  width and direct bypass are deliberately limited to `rawStraddle`; the first
  full gate exposed regressions in round126/127 fragment drags when they were
  applied to non-straddle center drops, and isolating the condition restored
  both without weakening either historical assertion.
- AGY M3 proposed a universal `before` anchor for backward three-pane drops
  onto the last center target. Main-session replay with an unmodified probe
  reproduced its 160ms result, but a main-only timing copy showed REF before
  the target at 0/160ms and after it at 180/320/500ms; at 320ms all tested
  ratios agreed on after. REF rectangles were still animating after
  `applyColumnState({applyOrder:true})`. The experimental product override was
  therefore reverted as a transient-driven rule, not adopted as parity.
- The new `column-menu-round143.spec.ts` adds **7 scenarios × 2 hosts = 14**
  cases: raw-after left pins below/above the rewrite boundary, right-pinned
  and unpinned far-last raw straddles, nested hidden subgroup edges followed
  by unhide, and two settled backward-three-pane after controls. The latter
  wait 400ms after applyOrder so animation-time placement cannot become the
  expected contract. Round126+127+143 focused browser verification passed
  **42/42** after the raw-straddle gate; eight focused Vitest files passed
  **116/116**, and changed-file ESLint and `git diff --check` passed.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **175 files / 1632 tests**;
  coverage **99.18 / 97.19 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **1029 passed / 0 failed / 0 flaky / 0 skipped**;
  vendor provenance **2/2**; core/compat gzip **44979/9688 B**, without raising
  either budget. React17/18/19 pack/matrix, TS4.9/5.9 resolver checks,
  source-map/build, compat-dist smoke, release docs, ESLint, TypeScript, DAG,
  parity-ledger and dead-code checks also passed. The first gate's only two
  failures were the fragment regressions described above; the final gate was
  fully green after narrowing the new branch.

## 152. Round-144 cross-pin far-last widths and shifted straddle anchors

- For `rawStraddle`, pinned and center targets now use the complete visible
  trailing-source width in the far-last threshold; non-straddle drags retain
  `convertedWidth`. This fixes left/right pinned targets whose converted width
  was zero or omitted same-pin trailing leaves, and avoids counting leading
  mismatched leaves on right-pinned targets. The direct far-last bypass remains
  limited to raw straddles.
- Forward compensated drops resolve the displayed target leaf spanning
  `placement.at - trailingWidth`, rather than stepping back only one leaf.
  Backward drops symmetrically use `placement.at + leadingWidth`, including
  left-pinned leading leaves. Offsets below zero anchor `before` the first
  visible leaf; offsets at or beyond total target width anchor the last leaf
  `after`. Nested subgroup hidden edges are expanded at the resolved leaf.
- The negative-offset path deliberately uses only the first visible leaf. The
  first implementation called the general hidden-edge helper and absorbed a
  hidden raw predecessor before that leaf; round135's OpenGrid regression
  caught the difference. Restoring the narrow anchor preserved both U5 and the
  historical hidden membership without changing any old assertion.
- The new `column-menu-round144.spec.ts` adds **18 scenarios × 2 hosts = 36**
  cases covering pinned thresholds, mixed leading/trailing widths, multi-leaf
  and interior shifts, negative and over-total offsets, displayed-only
  straddles, nested hidden edges/unhide, successive drags and resize. All four
  unmodified AGY probes finished with **0 diffs across 38 scenarios** after the
  fix. Eight focused Vitest files passed **116/116**; round135+144 browser
  verification passed **56/56**, and the other historical round126/127/132/
  137–143 controls passed **183/184** before that isolated hidden correction.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **175 files / 1632 tests**;
  coverage **99.18 / 97.19 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **1065 passed / 0 failed / 0 flaky / 0 skipped**;
  vendor provenance **2/2**; core/compat gzip **44979/9688 B**, without raising
  either budget. React17/18/19 pack/matrix, TS4.9/5.9 resolver checks,
  source-map/build, compat-dist smoke, release docs, ESLint, TypeScript, DAG,
  parity-ledger and dead-code checks also passed.

## 153. Round-145 backward shifted-anchor preservation

- A resolved backward `shiftedAt` anchor is no longer overwritten by the
  legacy mixed-pin first-leaf rewrite on interior hits. The exception is
  deliberately narrow: a right-pinned source hitting the first target leaf
  without a left-pinned or later/interior hit keeps the old `b:after` live-shift
  behavior, as required by the matching `BM2b` control. Left/mixed sources and
  interior hits retain the exact last/interior leaf and side selected by the
  compensated offset.
- The shifted-anchor hidden-edge call no longer admits unrelated flat hidden
  predecessors. Nested hidden descendants of the selected target leaf's
  non-overlapping ancestor still move with the anchor; the seventh
  `includeUnrelated` argument remains only on the non-straddle direct-backward
  hit path established in round139.
- The new `column-menu-round145.spec.ts` adds **12 scenarios × 2 hosts = 24**
  cases for two-/three-/four-leaf over-total drops, pinned targets and moved
  ids, successive drags, nested hidden groups, the right-pinned first-leaf
  control, and unrelated flat versus nested hidden edges with unhide. The
  three AGY probes reproduced all actionable findings; after the fix probe1
  was **0/11**, probe3 **0/10**, and probe2 matched `BM2b`/`BM2c` plus its
  hidden, lock and fragment controls. `BM2a` remains the recorded live
  mixed-pin coordinate-shift transient.
- Focused verification: new spec **24/24**; round126/127/132/135/137–144
  historical controls **220/220**; eight Vitest files **116/116**. The first
  broad `!shiftedAnchor` rewrite suppression was narrowed after `BM2b`
  regressed, before the final green runs.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **175 files / 1632 tests**;
  coverage **99.18 / 97.19 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **1089 passed / 0 failed / 0 flaky / 0 skipped**;
  vendor provenance **2/2**; core/compat gzip **44979/9688 B**. Release docs,
  TypeScript, ESLint, size, DAG, dead-code, isolated npm pack and
  React17/18/19 + TS4.9/5.9 matrix, compat-dist smoke and parity-ledger checks
  all passed.

## 154. Round-146 pointer partial-pinned commits and shifted-anchor preservation

- Forward pointer drags now commit their resolved UI order even when the
  target is a partially pinned left/right fragment. The round126 suppression
  remains for programmatic/keyboard placements without pointer `at`; its
  unchanged unit control still pins the mixed source and avoids a redundant
  order move. This separates genuine pointer drops from the historical
  synthetic-placement no-op without weakening that assertion.
- The backward shifted-anchor exception preserves the old right-pinned
  first-hit rewrite only when visible trailing source width exceeds 150px.
  At or below that narrow empirical boundary the resolved shifted anchor is
  not overwritten. A global removal had broken the matching `BM2b`, `R2a` and
  `R2f` controls; narrowing the condition restored them without editing any
  historical test. Width sweeps also showed leading-width and pointer-ratio
  dependence, so 150px is not a universal drag threshold and those geometries
  require fresh evidence before generalization.
- The new `column-menu-round146.spec.ts` adds **14 scenarios × 2 hosts = 28**
  cases for left/right partial-pinned targets, negative offsets, near-last and
  displayed-only straddles, nested hidden order/unhide, successive drags,
  two-/three-/four-leaf low-trailing right-pin anchors, and wide-trailing and
  two-right-pin controls. Focused verification passed: new spec **28/28**,
  round126+145 **36/36**, round127/132/135/137–144 **208/208**, and all
  compat column-menu Vitest files **26 files / 202 tests**. Changed-file
  ESLint and `git diff --check` passed; `menu-props.ts` is **296 lines** and
  the new spec **268 lines**.
- Unmodified AGY probes replay with all nine reported partial-pinned cases
  and the reported 40/60px actionable right-pin cases matching. `R1b` and
  `R2c` remain in the recorded 80/100px three-leaf live mid-drag
  coordinate-shift class. `ID17` s1 remains an unconfirmed fragment observation
  after unsorted probe geometry; `ID17_sorted` s2–s4 and the other reactive,
  lock, API and one-leaf controls match. No group-splitting or pure
  cross-pane architectural boundary was reclassified as fixed.
- After the gate, seven additional main-only width boundary probes matched
  on both hosts: ratio 0.1 with three trailing-width combinations and
  `m100`/`m140` leading widths at ratio 0.5, plus their `m180` controls.
  These were diagnostic observations, not new general threshold rules or
  additional tracked scenarios.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **175 files / 1632 tests**;
  coverage **99.18 / 97.19 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **1117 passed / 0 failed / 0 flaky / 0 skipped**;
  vendor provenance **2/2**; core/compat gzip **44979/9688 B**. Release docs,
  TypeScript, ESLint, size, DAG, dead-code, isolated npm pack and
  React17/18/19 + TS4.9/5.9 matrix, compat-dist smoke and parity-ledger checks
  all passed.

## 155. Round-147 trailing-tail compensation and penultimate rewrite anchors

- The backward shifted-anchor legacy overwrite now uses visible trailing
  source leaves sorted by displayed order. Its narrow guard compares
  `trailingWidth + trailingTail <= 220`, where `trailingTail` is the width of
  every trailing leaf after the first. This covers additional unpinned and
  right-pinned siblings without equating them to compat `convertedWidth`.
  Diagnostic measurements in `TW1b` gave `u100/d60` as trailing width 160 but
  converted width 60, so AGY's suggested direct substitution was not copied
  as a general geometric formula. The guard only decides whether the old
  overwrite runs; compensated offset resolution still selects the final leaf.
- When that overwrite runs for a backward `shiftedAnchor`, its target is the
  penultimate displayed target leaf rather than always the first. Two-leaf
  targets are unchanged because both indices are zero; three-/four-leaf
  targets now use `c:after`/`f:after` instead of splitting at `b:after`.
- The new `column-menu-round147.spec.ts` adds **17 scenarios × 2 hosts = 34**
  cases for 2/3/4-leaf targets, extra trailing leaves, nested hidden/unhide,
  successive drags, reactive resize, newly visible trailing columns, the
  `d70 -> d71` boundary and an interior-leading control. The first run had
  four driver errors after the source collapsed to fragment occurrence 0 and
  because the resize sequence lacked the original second pre-drag reset; only
  the new driver/precondition was fixed, with all REF/OG expectations kept.
  Final new-spec result **34/34**; round145+146 controls **52/52**; compat
  column-menu Vitest **26 files / 202 tests**. `menu-props.ts` is **301 lines**
  and the new spec **306 lines**.
- Unmodified AGY replay: `RPin1a–i` **0/12 diffs**, all `TW1a–g`, `TW2a–e`
  and `TW3a–c` match, `S1/S2/S3/S4/S5_grip/RC15/ID18/FM18` match, and round146
  probe1/probe2 each finished **0/14**. Former
  `R1b` and `R2c` now match; `BM2b` and the round146 wide/two-pin controls
  remain matched. `MF1a/MF1c/MF1d/MF2a` stay isolated as specific
  three-fragment first-step observations, and probe4 `S5` is the known grip
  selector artifact. A main-only 18-point first-leaf/right-pin width sweep
  matched on both hosts at first widths 60/100/140, with the same `d70/d71`
  boundary; these remain diagnostic geometries, not a universal threshold.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **175 files / 1632 tests**;
  coverage **99.18 / 97.19 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **1151 passed / 0 failed / 0 flaky / 0 skipped**;
  vendor provenance **2/2**; core/compat gzip **44979/9688 B**, unchanged from
  round146. TypeScript, release docs, ESLint, size, DAG, dead-code, isolated
  package/matrix, compat-dist smoke and parity-ledger checks all passed.

## 156. Round-148 fragment-aware reach and target-leaf walkback

- The previous `trailingWidth + trailingTail` guard treated every trailing
  source leaf as one flat tail and jumped directly to a hard-coded
  penultimate target index. Fresh AGY probes showed that this ignored the
  target last leaf's width, could not walk across two or three target leaves,
  and used leaves outside the actual dragged fragment when computing reach.
  The old expression is removed only from the backward `shiftedAnchor`
  mixed-pin rewrite; forward `trailingWidth` compensation and all straddle,
  direct-hit, pin-lane and partial-pinned branches remain intact.
- In the narrow right-pinned/no-left/first-hit branch, `dragged` now comes
  from the displayed fragment named by `sourceId`, while `allSource` still
  supplies the complete original group for movement. `reach` is half the
  visible dragged-fragment width plus eligible visible source leaves after
  that fragment's last displayed index. Starting at the target's last leaf,
  the walk moves left while `reach > consumed + currentLeafWidth + 10`.
  If no move off the last leaf occurs, the prior last-leaf `after` anchor is
  retained. The strict comparison and `+10` are empirical for the measured
  B1/B2/B3 boundaries, not a universal drag constant.
- The new `column-menu-round148.spec.ts` adds **19 scenarios × 2 hosts = 38**
  cases for wide/narrow target last leaves, 2/3/4-leaf walkback, a second
  displayed source fragment, reactive resize, nested hidden/unhide
  membership, a second drag after reset and the exact `d90/d91`, `d50/d51`,
  `d170/d171` threshold pairs. A first-run factory error named three-leaf
  targets `b,c,f` instead of the probed `b,c,e`; only that mapping and a
  duplicate second-reset listener were corrected. No REF/OG expectation was
  relaxed or changed. Final new-spec result **38/38**; round145–147 browser
  controls **86/86**; compat column-menu Vitest **26 files / 202 tests** and
  core column-order/anchor/state Vitest **3 files / 38 tests**.
- Unmodified AGY before reproduction gave 4 diffs in probe1, 9 in probe3
  and 3 in probe4. After the narrow patch, those probes finished **10/10**,
  **10/10** and **7/7 MATCH** respectively. RC16a/RC16b, FM19, ID19_clean and
  chooser controls matched. `ID19 s1` remains an isolated live mid-drag
  multi-fragment observation, not a newly established committed-order
  defect. `menu-props.ts` is **320 lines** and the new spec **303 lines**.
- Selected older probes found no new delta: r147 probe1 **0/12** and probe5
  **0/5**; r145/r146 controls and the remaining r147 output match their
  round147 logs apart from the already recorded `BM2a`, `ID17`/`ID17_clean`,
  `MF1a/MF1c/MF1d` and probe4 `S5` observations. Round148 probe2 retains
  only the isolated `ID19 s1` live-step diff, while probe5 is **0/2 diffs**.
- Full `verify:m7`: **PASS** (exit 0) — Vitest **175 files / 1632 tests**;
  coverage **99.18 / 97.19 / 98.85 / 99.18**; product browser **139/139**;
  differential/wire Chromium **1189 passed / 0 failed / 0 flaky / 0 skipped**;
  vendor provenance **2/2**. Final core/compat gzip **44979/9688 B**, within
  **45000/10000 B**. TypeScript/build, release docs, ESLint, size, DAG,
  dead-code, isolated npm pack and React17/18/19 + TS4.9/5.9 matrix,
  compat-dist smoke and parity-ledger checks all passed.

## 157. Round-149 insertion-slot arbitration and first-leaf clearing

- The backward shifted-anchor path now records its insertion slot as
  `leafIndex` for `before` and `leafIndex + 1` for `after`. The reach
  walkback no longer requires a first hit, absence of left-pinned sources or
  an `after` compensated drop. It covers the evidenced center-target
  right-pinned/mixed-source and left-target/unpinned paths, then replaces
  the shifted anchor only when `rewriteIndex + 1 < shiftedPos`.
- The walk can decrement below zero. An all-clear result drops
  `displayedTarget[0]:before` without absorbing a leading hidden predecessor;
  otherwise the selected leaf retains the established pin-dependent side and
  hidden-edge expansion. The first target leaf uses `+9` under the strict `>`
  comparison, versus `+10` for later leaves, matching the measured
  `reach=209/210` boundary. These are geometry-specific empirical offsets, not
  universal constants. The legacy first-leaf rewrite no longer overwrites a
  backward shifted anchor after the reach comparison.
- The new `column-menu-round149.spec.ts` adds **15 scenarios × 2 hosts = 30**
  cases for all-clear/first-leaf behavior, the 209/210 boundary, interior and
  last-leaf hits, left+right and left-only sources, smaller shifted insertion
  slots, reactive resize and nested hidden/unhide membership. The driver
  accepts an explicit hit leaf and sorts repeated `G1` fragments by viewport
  x. Final new-spec result **30/30**; round145–148 controls **124/124**;
  compat column-menu Vitest **26 files / 202 tests** and core
  order/anchor/state Vitest **3 files / 38 tests**. `menu-props.ts` is
  **327 lines** and the new spec **292 lines**.
- Unmodified AGY before reproduction gave 7 diffs in probe1, 11 in probe2
  and 3 in probe4; probe3 confirmed `d169/reach209` at `b:after` and
  `d170/reach210` at `b:before`. After the patch, probe1 finished **12/12**,
  probe2 **15/15** and probe4 **6/6 MATCH**, including RC17/ID20/FM20.
  Probe3's REF sweep agrees with the corrected all-clear threshold.
- The first full M7 attempt passed all static, unit, size, package and
  product-browser checks but had one REF-only round120 focus timing failure;
  that unchanged file passed **10/10** on isolated retry. The complete M7
  rerun passed: Vitest **175 files / 1632 tests**, coverage
  **99.18 / 97.19 / 98.85 / 99.18**, product browser **139/139**,
  differential/wire Chromium **1219 passed / 0 failed / 0 flaky / 0 skipped**,
  vendor provenance **2/2**. Final core/compat gzip **44979/9688 B**, within
  **45000/10000 B**. TypeScript/build, release docs, ESLint, size, DAG,
  dead-code, isolated npm pack and React17/18/19 + TS4.9/5.9 matrix,
  compat-dist smoke and parity-ledger checks all passed.

## 158. Round-150 uniform backward reach arbitration

- The backward shifted-anchor reach walkback no longer requires `mixed` or a
  selected pin combination. Every backward placement with a recorded
  `shiftedPos` uses the existing fragment-width, leading-width and `+9/+10`
  geometry comparison. This covers pure unpinned targets, center targets with
  left/null sources, left targets with right-only sources, right-pinned
  targets and one-leaf grouped or flat targets without weakening the separate
  legacy first-leaf rewrite or any hit-anchor/straddle/partial-pin guard.
- For `rewriteIndex >= 0`, the replacement is unconditionally
  `displayedTarget[rewriteIndex]:after`, because slot `rewriteIndex + 1` is
  after that leaf in every lane. Hidden-edge expansion receives the same side.
  `rewriteIndex < 0` still drops the first target leaf as `before` without
  absorbing a leading hidden predecessor. `leftRewrite` remains only in the
  legacy non-shifted-anchor block. `menu-props.ts` is **325 lines**.
- Before editing, four unmodified AGY probes reproduced **19/44 MATCH and
  25 DIFF**. After rebuilding, all **44/44 MATCH**, including 209/210 and
  109/110 boundaries, pure left/right/unpinned lanes, nested hidden/unhide,
  successive no-reset drags, `ID21`, `RC18` and `FM21`.
- Added `column-menu-round150.spec.ts` (**302 lines**) with **17 scenarios ×
  2 hosts = 34 cases**, asserting full state, displayed order, moved ids and
  `toIndex`, hidden membership and successive gestures: **34/34 passed**.
  Round145–149 controls passed **154/154**. Compat column-menu Vitest passed
  **26 files / 202 tests**, all core column-menu Vitest **37 files / 268
  tests**, and the AGY-focused selection **8 files / 116 tests**.
- Full build, ESLint, compat type-check, parity and `git diff --check` passed.
  Parity remained **1034 total / 101 active / 933 mapped-pending**, coverage
  **0.0977**, dirty ledgers **0**, errors **[]**. Final core/compat gzip was
  **44979/9688 B**, within **45000/10000 B**.
- The first complete M7 run passed every static, unit, size, package, product
  browser, smoke and ledger check, but its default 9-worker wire run had
  **84 browser timeout failures among 1253** tests across unrelated modules;
  **1169 passed**. The unchanged 84 failures all passed when rerun with
  **3 workers**. A complete unchanged differential rerun with 3 workers then
  passed **1253 / 1253, 0 failed, 0 flaky, 0 skipped** in 11.9 minutes. This
  was recorded as local Chromium parallel-resource instability, not a
  behavioral assertion regression; no test timeout, retry or expectation was
  changed.

## 159. Round-151 non-source spans for shifted drag anchors

- Straddle `shiftedAt` resolution and backward reach walkback now use the
  visible non-source span in the target pin lane rather than only the hit
  group/fragment. Backward span starts at `displayedFirst` and ends before the
  first visible dragged leaf; forward span includes preceding lane columns,
  with their widths added as `targetOffset` to the hit-relative `placement.at`.
  This covers intervening flat leaves, adjacent groups, later fragments of a
  split target and columns before the source. Forward expansion to `expanded`
  still requires the actual last target leaf; backward all-clear still emits
  `displayedTarget[0]:before` and does not cross a preceding `p`.
- The existing reach thresholds, strict comparisons, hidden-edge expansion,
  hit-anchor/bypass logic, legacy first-leaf rewrite and partial-pin guards
  remain unchanged. `menu-props.ts` is **342 lines**. The 220/222 and 380/382
  boundaries are measured geometry evidence, not universal constants.
- Before editing, four unmodified AGY probes reproduced **20/40 MATCH and
  20 DIFF**. After rebuilding, all **40/40 MATCH**, including `H5`, `O1–O9`,
  `S2b/S3/S4a–S4d/S5`, `SP1/SP2`, left/right/mixed pins and hidden/unhide.
- Added `column-menu-round151.spec.ts` (**268 lines**) with **17 scenarios ×
  2 hosts = 34 cases**, asserting complete state, displayed order, moved ids,
  `toIndex`, hidden membership and successive gestures: **34/34 passed**.
  Round145–150 controls passed **188/188**. Compat column-menu Vitest passed
  **26 files / 202 tests**, all core column-menu Vitest **37 files / 268 tests**.
- Full M7 gate exited **0** with `ok: true`: **1632 Vitest tests**, **139
  product browser tests**, vendor provenance **2/2**, and wire differential
  **1287 passed / 0 failed / 0 flaky / 0 skipped** in 12.1 minutes. Build,
  ESLint, TypeScript, coverage, size, DAG, dead-code, isolated npm pack,
  compat-dist smoke and parity ledger all passed. Parity remained **1034
  total / 101 active / 933 mapped-pending**, coverage **0.0977**, dirty ledgers
  **0**, errors **[]**. Final gzip remained **44979/9688 B** within
  **45000/10000 B**.

## 160. Round-152 same-group anchors and removed-column snapshots

- Same-group fragment-onto-fragment targets now enter the existing straddle
  slot resolver when the first adjacent non-source column is found. For
  forward drags, `targetOffset` uses the whole non-source span when the first
  target leaf itself is absent; the shift also subtracts the displayed target
  width for same-group sources. Backward same-group reach rewrites clamp at
  `rewriteIndex = 0`, preserving the measured `b:after` stop instead of clearing
  to `b:before`. Non-source spans, strict width comparisons, hidden-edge
  expansion and the other hit/pin/partial-pin guards are unchanged.
- Removed leaf ids retain their last known seed/definition, hidden flag, pin
  and effective width in the core facade reader. This keeps previously handed
  out refs and the column captured by an open-menu close event stable after a
  reactive `columnDefs` removal. The active state maps and definition-derived
  `getColumn()` membership still exclude removed ids; re-adding an id drops
  its old snapshot. Compat display-name resolution falls back to the removed
  ref's exposed `ColDef`, preserving explicit `headerName` without reviving
  the id in `getColumn()` or `getColumns()`.
- Before editing, the six unmodified AGY probes reproduced **31/47 MATCH and
  16 DIFF**. After rebuilding, all **47/47 MATCH**: probe1 **14/14**, probe2
  **9/9**, probe3 **4/4**, probe4 **6/6**, probe5 **11/11** and probe6 **3/3**.
  This includes `SG1–SG5`, all `SG_B/SG_F/SG_3F/SG_LP` controls, `SG_B5/B6`,
  `A3`, `R1`, `R2` and `C1`.
- Added `column-menu-round152.spec.ts` (**237 lines**) with **8 drag scenarios
  × 2 hosts** and **2 removed-reference scenarios × 2 hosts**, totaling **20
  cases**. Final new-spec result **20/20**; round150–151 controls **68/68**,
  giving **88/88** across the three files. The first run's two menu-event
  failures were a driver-specific extra null-column notification in the AGY
  setup, absent on both hosts in the Playwright driver; only that duplicate
  notification assumption was removed.
- Selected column-menu unit tests passed **64 files / 487 tests**: compat
  **26/202**, core column-menu **37/268**, and core engine column-menu
  **1/17**. Changed ESLint, core/compat TypeScript, build and `git diff
  --check` passed. `menu-props.ts` is **348 lines**, the core store **350**,
  and final gzip remained **44979/9688 B** within **45000/10000 B**.
- Parity remained **1034 total / 101 active / 933 mapped-pending**, coverage
  **0.0977**, dirty ledgers **0**, errors **[]**. The complete 3-worker M7 gate
  exited **0** with `ok: true`: **1632 Vitest tests**, **139 product browser
  tests**, vendor provenance **2/2**, and wire differential **1307 passed /
  0 failed / 0 flaky / 0 skipped** in 12.3 minutes. Build, ESLint, TypeScript,
  coverage, size, DAG, dead-code, isolated npm pack, compat-dist smoke and
  parity ledger all passed.

## 161. Round-153 per-lifetime refs and full preceding-lane reach

- Core facade readers are now owned by column lifetime rather than only by
  `colId`. An active reader still delegates seed, visibility, pin and width to
  the current state maps; removing that id freezes its own seed/hidden/pin/
  width and returns detached visible index `-1`, then removes only the active
  lifetime entry. Reinsertion allocates a fresh reader, so old refs and
  menu/chooser close-event columns neither reconnect nor inherit a later
  lifecycle's snapshot. `getRef()` remains null for absent active ids, and the
  active map does not retain an unbounded removed-id history.
- Compat display-name resolution checks a column-shaped key's own
  `getColDef()` before the active seed/id fallback. Same-group drags no longer
  take the cross-group `bypassStraddle` overwrite. Their backward reach uses
  the complete non-source target-pin lane before the first dragged leaf, while
  shifted-slot geometry keeps the original span; the rewrite comparison adds
  the two spans' length difference and the all-clear anchor uses the full
  walk span. Other lanes and strict width thresholds are unchanged.
- Before editing, six unmodified AGY probes reproduced **19/46 MATCH and 27
  DIFF**, comprising 22 confirmed defects, three carried pure cross-pane
  pointer residuals, one `setColumnsVisible([oldRef])` instance-mutation nuance
  and one selector artifact. After rebuilding, every confirmed scenario
  matched: probe1 **5/6**, probe2 **3/4**, probe3 **10/13**, probe4 **5/6**,
  probe5 **12/12** and probe6 **5/5**. All round152 control probes matched,
  including `SG_B3/B5/B6`, reactive identity and chooser handoff.
- Added `round153-driver.ts` (**86 lines**),
  `column-menu-round153-drag.spec.ts` (**94**) and
  `column-menu-round153-reactive.spec.ts` (**168**). The **10 drag scenarios ×
  2 hosts** and **4 reactive scenarios × 2 hosts** total **28 cases**, all
  passing. They cover forward far-last-hit no-op regressions, full-lane
  backward clears, 218/220/222 px controls, repeated remove/add cycles,
  old/new display names and menu/chooser close payloads. Round150–152 controls
  passed **88/88**.
- Selected column-menu unit tests passed **64 files / 489 tests**. Changed
  ESLint, core/compat TypeScript, builds and `git diff --check` passed.
  `menu-props.ts` and the core store are **350 lines**, the compat state API
  **191**, and gzip remained **44979/9688 B** within **45000/10000 B**.
  Parity remained **1034 total / 101 active / 933 mapped-pending**, coverage
  **0.0977**, dirty ledgers **0**, errors **[]**.
- Full 3-worker M7 gate **passed**: Vitest coverage **175 files / 1632
  tests**, product browser **139/139**, vendor provenance **2/2**, and wire
  conformance **1335 passed / 0 failed / 0 flaky / 0 skipped** in **12.5
  minutes**. Build, ESLint, TypeScript, coverage, size, DAG, dead-code,
  isolated npm pack, compat-dist smoke and parity ledger all passed.

## 162. Round-154 clean reactive, pinned-drag and M7 surface audit

- Independent AGY medium review returned **PASS** with no confirmed defects.
  Its five unmodified probes were rerun sequentially by the main session on
  the existing builds and live conformance server: **39/39 MATCH, 0 DIFF**
  (**12 + 6 + 10 + 6 + 5**). Focused store/API/menu-props Vitest reported
  **3 files / 51 tests passed**. No product source or tracked test changed.
- Coverage added opposite-half same-group forward/backward drops across two
  and three fragments, unequal widths and leading-column variants; hidden
  preceding lanes and complete definition trees after successive same-group,
  cross-group and programmatic moves; left/right pinned lanes and full
  clear/re-add identity isolation. Settled order, moved events and
  `getColumnDefs()` matched.
- Reactive checks covered sort events after removals, event payload refs for
  resize/pin/visibility/move/sort across remove/reinsert cycles, in-place
  `defaultColDef` updates, nested-group ids after repeated removal/reversal,
  apply/reset state after detachment, and duplicate-field removal/reinsert.
- Additional M7 surfaces matched for mixed width batches and min/max clamps,
  in-place width removal, duplicate `applyColumnState` ids, suppressed menu
  buttons versus hidden columns, repeated chooser-open requests, keyboard
  sort/menu/Escape focus restoration, and the full Reset Columns event
  sequence. Previously recorded live-preview, cross-pane pointer, detached
  visibility-instance, group-splitting and popup residuals remain excluded
  unless a fresh settled consequence is demonstrated.

## 163. Round-155 width event arguments and intermediate mutations

- `setColumnWidths(entries, finished?, source?)` now forwards the public
  `finished` flag and string source to the core store. A `finished:false`
  batch emits only when at least one accepted entry differs from the current
  or preceding duplicate target; unchanged and atomically rejected batches
  stay silent. Finished calls retain their existing events for unchanged and
  rejected batches, including all requested valid ids in multi-column
  payloads. Duplicate round-trips such as `120 -> 160 -> 120` therefore count
  as intermediate mutations without changing the final width map.
- Direct public calls continue to report `flexColumns: []`, including custom
  sources such as `uiColumnResized`, `autosizeColumns` and the empty string.
  The compat API marks those calls explicitly; real pointer resize and
  autosize paths retain `flexColumns: null`. The store remains at **350
  lines**, and the compat state API is **197**.
- Before editing, the five unmodified AGY probes reproduced **20/26 MATCH**,
  with `API1`, `DEEP1`, `S1` and `M5_1` confirming the same width defect.
  After the fix they total **24/26 MATCH**: probe1 **5/6**, probe2 **6/6**,
  probe3 **5/5**, probe4 **4/5** and probe5 **4/4**. The only remaining
  differences are the mapped-pending `lockPosition/marryChildren` observation
  and the carried `GD1` group-splitting residual.
- Added `column-menu-round155-width-api.spec.ts` (**114 lines**) with two
  scenarios × two hosts covering source/finished forwarding, false-batch
  suppression, duplicate intermediate writes, partial invalid batches and
  final widths: **4/4 passed**. Nine historical width/resize/API specs passed
  **30/30**. Core/compat column-menu Vitest passed **63 files / 470 tests**.
  ESLint, TypeScript, builds and `git diff --check` passed; gzip remained
  **44979/9688 B** within budget.
- Full 3-worker M7 gate **passed**: Vitest coverage **175 files / 1632
  tests**, product browser **139/139**, vendor provenance **2/2**, and wire
  conformance **1339 passed / 0 failed / 0 flaky / 0 skipped** in **12.5
  minutes**. Build, ESLint, TypeScript, coverage, size, DAG, dead-code,
  isolated npm pack, compat-dist smoke and parity ledger all passed.

## 164. Round-156 explicit-state coercion and displayed autosize order

- `applyColumnState` now treats every explicit non-undefined `pinned` value
  outside `true`/`left`/`right` as `null`, matching `setColumnsPinned`.
  Explicit invalid `sort` values survive compat translation as an own
  `sort: undefined` field, so they shadow `defaultState.sort` without becoming
  sort updates. Omitted `pinned` and `sort` keys still inherit defaults;
  explicit `pinned: undefined` also inherits because its normalized value is
  absent, while invalid strings/numbers/booleans unpin. This corrects both
  direct entries and `defaultState` coercion, including exact coalesced
  `columnPinned` and `sortChanged` event lists.
- Autosize All now receives visible columns in displayed pin-lane order
  `left -> center -> right` for both the menu token and public
  `autoSizeAllColumns()`. The core ordering helper is shared with column
  projection; full `store.order`, zone move calculations and hidden-column
  filtering are unchanged. In the verified `a(right), b(center), c(left),
  d(hidden)` layout, both paths emit `columnResized.columns: ['c','b','a']`,
  including after a full-order move of `b`.
- Before editing, all four unmodified AGY probes reproduced `SR4`, `AW1`, `V1`
  and `V2`. After the fix probe1 is **5/5**, probe2 **4/4**, probe4 **7/7**;
  probe3 remains **3/6** with only carried `PC3`/`PC6` popup-stacking timing
  and the `PC4` selector artifact independently disproved by `V3`. Thus all
  confirmed round156 scenarios match, with **19/22** raw probe totals and no
  new active residual.
- Added `column-menu-round156-state-order.spec.ts` (**169 lines**), two
  scenarios × two hosts covering direct/default pin coercion, invalid sort
  shadowing, exact events/state, and menu/API autosize order: **4/4 passed**.
  Historical round20/21/153/155 browser controls passed **40/40**. Core/compat
  column-menu Vitest passed **63 files / 470 tests**. ESLint, TypeScript,
  builds and `git diff --check` passed; gzip remained **44979/9688 B** within
  budget. Store and menu-props remain **350 lines** each.
- Full 3-worker M7 gate **passed**: Vitest coverage **175 files / 1632
  tests**, product browser **139/139**, vendor provenance **2/2**, and wire
  conformance **1343 passed / 0 failed / 0 flaky / 0 skipped** in **12.6
  minutes**. Release docs, ESLint, TypeScript/build, coverage, size, DAG,
  dead-code, isolated npm pack, compat-dist smoke and parity ledger all
  passed. Parity remains **1034 total / 101 active / 933 mapped-pending**,
  coverage **0.0977**, dirty ledgers **0**, errors `[]`.

## 165. Round-157 state truthiness, provider selection and resize payloads

- `applyColumnState` now coerces every defined `hide` value with JavaScript
  truthiness for both direct entries and `defaultState`; `undefined` remains
  absent so it can inherit the default. Thus `1`, `'false'`, `'yes'` and `[]`
  hide, while `0`, `''`, `null`, `NaN` and `false` show. Exact coalesced
  `columnVisible` payloads match in the new dual-host matrix.
- Disabled custom parents no longer open through ArrowRight or execute a
  child through Enter; pointer and activation guards remain unchanged.
  Provider selection now distinguishes an undefined source from a selected
  provider returning a non-array value. The first defined source among
  column `columnMenuItems`, grid `getColumnMenuItems`, column
  `mainMenuItems` and grid `getMainMenuItems` is the only one invoked; its
  non-array result becomes `[]` and suppresses the menu, while an undefined
  source still falls through.
- `getAllDisplayedVirtualColumns()` now uses visible `center -> left ->
  right` order independently of displayed `left -> center -> right` order.
  Public displayed-column order, per-lane getters and Autosize All are
  unchanged. Real pointer resize now passes `flexColumns:[]` for every
  intermediate and final `uiColumnResized` event; non-interaction bridge
  updates and core definition/autosize paths retain `null`.
- Before editing, the unmodified AGY probes reproduced all five confirmed
  findings. Afterward probe3 is **5/5 MATCH**; probe1's `S1` and probe2's
  `SV2` are fixed, with their control cases still matching. `SV1/S3` retain
  only raw non-number `sortIndex` passthrough (`'0'`, `'invalid'`, `false`),
  and `S4` retains the intentional string-displayName extension. `MC1` no
  longer opens the disabled child, but a separate focus-selection edge
  remains: after programmatic focus on the disabled parent, REF ArrowRight
  opens an adjacent enabled `ActionAndSub`, whereas OG leaves it closed.
  This needs a sibling/keyboard matrix rather than a disabled-child fix.
- Added `column-menu-round157-state-virtual.spec.ts` (**129 lines**) and
  `column-menu-round157-menu-pointer.spec.ts` (**209 lines**), totaling
  **10/10 passed** across both hosts. Focused column-menu Vitest passed
  **6 files / 70 tests**; historical resize/width/state/keyboard controls
  passed **92/92**. ESLint, TypeScript/builds, page generation and
  `git diff --check` passed. `column-state-api.ts` is **199 lines**, while
  the core store and compat `menu-props.ts` remain **350** each. Gzip is
  **44979/9688 B** within **45000/10000 B**.
- The first full gate run had **1350 passed / 3 browser timeouts**, including
  one REF setup timeout; those three groups then passed **22/22 serially**.
  A complete 3-worker M7 rerun **passed**: Vitest coverage **175 files /
  1633 tests**, product browser **139/139**, vendor provenance **2/2**, and
  wire conformance **1353 passed / 0 failed / 0 flaky / 0 skipped** in
  **12.7 minutes**. Release docs, ESLint, TypeScript/build, coverage, size,
  DAG, dead-code, isolated npm pack, compat-dist smoke and parity passed.
  Parity remains **1034 total / 101 active / 933 mapped-pending**, coverage
  **0.0977**, dirty ledgers **0**, errors `[]`.

## 166. Round-158 provider envelopes, raw move targets and keyboard-disabled submenus

- All four custom-menu providers now receive the same base envelope:
  `api`, wrapped `column`, `columnGroup:null`, dynamic `context` and
  `defaultItems`. `columnMenuItems` and `getColumnMenuItems` additionally
  receive `source:'columnMenu'`; neither `mainMenuItems` nor
  `getMainMenuItems` receives `source`, and none of the four receives
  `colDef`. Root/nested action params remain unchanged with `node:null` and
  `value:undefined`. The public callback types now describe these distinct
  column-menu and main-menu shapes while retaining action `colDef`.
- Direct `showColumnChooser()` keeps an own `postProcessPopup.column` key
  whose value is `undefined`, matching its other not-applicable popup fields.
  Menu, submenu and menu-to-chooser handoff behavior is unchanged: launching
  columns are wrapped refs and non-chooser absent columns remain `null`.
- API move targets are no longer coerced to `-1` in compat. The planners use
  `Number(target)` for placement and bounds, preserve the original value in
  `columnMoved.toIndex`, and retain native splice coercion for negative/NaN
  insertion. Thus `undefined`, `null`, `false` and `'abc'` move to index 0;
  `'1'` and `true` use index 1; `'-1'` follows native negative insertion;
  `'99'` and `Infinity` are silent no-ops. `moveColumnByIndex` still validates
  its numeric integer source. Successful API moves include own `toIndex` even
  for `undefined`; reset/apply moves still omit the key.
- Real ArrowDown/ArrowUp navigation to a disabled submenu parent now permits
  ArrowRight to open it, as REF does, while Enter remains inactive.
  Programmatic `.focus()` and pointer entry retain the round157 disabled
  guard; this does not reproduce REF's synthetic-focus split between DOM
  focus and its internal active item. Home/End remain intentional OG ARIA
  extensions over observed REF no-ops.
- Before editing, the unmodified AGY probes reproduced all three filed
  findings and `F3`. Afterward probe2 is **5/5 MATCH**, probe4 `P1/P2/P3`
  **MATCH**, probe5 `V1/V2` **MATCH**, and probe1 `F3` **MATCH**. `P4/V3`
  still omit the initial OG drag threshold in that driver; probe6's correct
  grip and threshold sequence was already **MATCH**, so no product change was
  based on those aggregate pointer artifacts. Own-key diagnostics separately
  confirmed API `toIndex:undefined` and reset omission on both hosts.
- Added `column-menu-round158-provider-move.spec.ts` (**185 lines**) and
  `column-menu-round158-chooser-keyboard.spec.ts` (**101 lines**): **14/14
  passed** across both hosts. All core/compat column-menu Vitest passed
  **63 files / 471 tests**; historical round56/117/124/157 browser controls
  passed **22/22**, including the programmatic-focus disabled guard. ESLint,
  TypeScript/builds, page generation and `git diff --check` passed. Gzip is
  **44979/9688 B** within budget; the core store remains **350 lines** and
  `column-state-api.ts` **199**.
- Complete 3-worker M7 gate **passed on the first run**: Vitest coverage
  **175 files / 1633 tests**, product browser **139/139**, vendor provenance
  **2/2**, and differential conformance **1367 passed / 0 failed / 0 flaky /
  0 skipped** in **12.9 minutes**. Release docs, ESLint, TypeScript/build,
  size, DAG, dead-code, isolated npm pack, compat-dist smoke and parity all
  passed. Parity remains **1034 total / 101 active / 933 mapped-pending**,
  coverage **0.0977**, dirty ledgers **0**, errors `[]`.

## 167. Round-159 nullish items, raw menu flags and source property keys

- Nullish and other non-object custom entries no longer make provider
  decoration or core resolution throw. `null`, `undefined` and `false` survive
  as blank root/submenu `menuitem` rows; following entries still render. The
  compat guard runs before reading `action`, and nested action wrapping is
  unchanged for real item objects.
- Custom `disabled` and `suppressCloseOnSelect` now use JavaScript truthiness:
  `1`/`'yes'` disable activation or keep the popup open, while `0`, `''`,
  `false` and `null` do not. A non-nullish `checked` value selects the
  configured checkbox/radio role (default `menuitemcheckbox`), including `0`,
  `false`, `''` and arbitrary strings; `null`/`undefined` leave a plain
  `menuitem`. ARIA preserves the raw value (`1` -> `"1"`, `0` -> `"0"`,
  `'yes'` -> `"yes"`), while only the visual tick uses truthiness. This avoids
  incorrectly rewriting REF's raw `aria-checked` to `"true"`.
- `moveColumnByIndex` validates `Number(from)` as an in-range integer but
  reads the original source property key. Canonical `'0'`/`'2'` strings and
  `1n` therefore work; `'00'`, `'01'`, `' 1 '`, `'+1'`, `'1.0'`, `'1e0'`,
  `'0x1'`, booleans, `null`, `undefined`, fractions and symbols remain no-ops
  because those keys are absent from the order array. A valid empty-string
  column id is still movable: only an undefined resolved id is rejected.
- Custom `icon` strings render as text in a dedicated icon slot, and
  `tooltip` no longer becomes a native `title`. A CSS pseudo-element provides
  the observed approximately two-second delayed hover/focus tooltip. REF
  inserts an HTML icon string as markup; OG deliberately escapes it as text
  to avoid injecting provider-controlled HTML. Thus plain text/emoji icons
  align, while HTML-icon DOM remains an intentional safety boundary rather
  than claimed full parity.
- Before editing, unmodified AGY probes reproduced all three filed findings.
  Afterward probe1 `L5` and probe6 `V1/V2/V3` report **MATCH**; the separate
  from-index matrix matches every listed value on both hosts, and the raw
  checked-value matrix matches roles/ARIA/markup semantics. Four deterministic
  24-step state/API fuzz seeds also matched returned state and complete move
  event observations. Probe6's later pointer section can time out when rerun
  independently; its three finding verdicts and the corrected r159/r158
  pointer sequences were already settled separately.
- Added three focused Vitest files (**6 tests**) and
  `column-menu-round159-custom-move.spec.ts`: **10/10** dual-host cases passed,
  including nullish nesting, raw flags/ARIA, source-key and empty-id moves,
  text icons and tooltip timing. All core/compat column-menu Vitest passed
  **67 files / 494 tests**; historical round56/117/124/157/158 controls passed
  **40/40**. ESLint, strict changed-file typechecking, builds, page generation
  and `git diff --check` passed. Gzip is **44992/9688 B**; `menu-popup.tsx`
  remains **350 lines**, `column-menu.ts` **276**, `column-move.ts` **52**,
  and `column-menu-dialect.ts` **112**.
- Final 3-worker M7 gate passed after the empty-id guard correction:
  `ok:true`; Vitest coverage **178 files / 1639 tests**, vendor provenance
  **2/2**, and differential conformance **1377 passed / 0 failed / 0 flaky /
  0 skipped** in **12.8 minutes**. Release docs, ESLint, TypeScript/build,
  size, DAG, dead-code, isolated npm pack, compat-dist smoke and parity all
  passed. Parity remains **1034 total / 101 active / 933 mapped-pending**,
  coverage **0.0977**, dirty ledgers **0**, errors `[]`.
- Previously recorded boundaries remain unchanged, including action-callback
  `this`, no-arg `applyColumnState()` throwing only in REF, synthetic-focus
  active-item separation, Home/End as an OG extension, popup stacking,
  live-drag/group-splitting/pure-cross-pane limits and mapped-pending
  size-to-fit/flex behavior.

## 168. Round-160 popup overlap, host-height scrolling and move-target coercion

- Pointer-opened submenus now overlap their parent by 2px in both opening
directions. Right opening uses `parentRect.right - 2`; left flipping uses the
observed 180px minimum width and `parentRect.left - 180 + 2`. Unmodified AGY
probe5 `F1` matches `gap:-2`, no pointer-drop point, successful Pin Left
activation, `pinned:"left"` and menu removal on both hosts. Absolute popup
coordinates still differ, so the aggregate probe JSON remains `DIFF`.
- Root menu height follows the actual popup host rather than a hard-coded 200px
viewport estimate. REF measured 200px in the standard fixture because
`#popup-parent` has a 200px client height; changing that host to 320px changed
the menu to 320px even beyond the viewport, while `popupParent:document.body`
allowed a natural 410px menu. OG sets the depth-zero root `maxHeight` to the
positioned parent client height (or window height for a static parent), with
border-box sizing and vertical scrolling. Nested submenus are not constrained
by this root-only value. Probe5 `F3` matches 200px height, scroller presence,
last-item visibility and the final click action; absolute positions differ.
- Truthy non-array `subMenu` values no longer crash compat wrapping or core
resolution. Only arrays are recursively wrapped; core normalizes other truthy
values to an empty child list while retaining the defined submenu and thus
`aria-haspopup="menu"`. Empty and separator-only arrays are unchanged. Probe5
`F4` is **MATCH** for string/number values and its existing controls.
- BigInt move targets now throw native `TypeError` in both `moveColumns` and
`moveColumnByIndex`, without changing order or emitting moved events. Unary
plus is used only for target conversion, retaining string/number coercion and
raw event `toIndex`. Source conversion remains distinct: `Number(from)`
validates the source but the original value is used as the array property
key, so source `1n` remains accepted. Unmodified probe2 is **5/5 MATCH**,
including complete `S1` output.
- The grouped-chooser focus finding was not stable and no product change was
retained. Earlier temporary treeitem fallback was fully reverted. Repeated
fresh-load, timing, structure and prefocus probes mostly observed REF on
`BODY`; the final matrix had 15/16 REF BODY runs and one grouped2 treeitem run,
while all 16 OG runs were BODY. During the first full gate, a flat chooser also
transiently focused a treeitem under load. Space/Escape behavior followed the
actual focus. The newly added universal BODY test was therefore removed, not
weakened; existing deterministic chooser Tab/focus tests remain green. This
load/timing-dependent initial-focus transition is an unresolved residual, not
a settled grouped-only contract.
- Added three Vitest files (**5 tests**) and
  `column-menu-round160-popup-runtime.spec.ts` (**194 lines**) with **8
dual-host cases**: both submenu directions, tall-menu scroll/click, non-array
subMenu and both BigInt APIs. Focused browser **8/8** passed; all core/compat
column-menu Vitest passed **70 files / 499 tests**, and historical
round27/30/157/158/159 controls passed **41/41**. ESLint, TypeScript/builds,
page generation and `git diff --check` passed. Gzip is **44998/9688 B**;
`menu-popup.tsx` is **349 lines**, `column-menu.ts` **277**, `column-move.ts`
**52**, and `column-menu-dialect.ts` **114**.
- The first complete M7 gate failed only its new unstable chooser assertion
(**1386 passed / 1 failed**). The cleaned final tree then passed the complete
3-worker gate: `ok:true`; Vitest **181 files / 1644 tests**, product browser
**139/139**, vendor provenance **2/2**, and differential conformance **1385
passed / 0 failed / 0 flaky / 0 skipped** in **12.8 minutes**. Release docs,
ESLint, TypeScript/build, size, DAG, dead-code, isolated npm pack,
compat-dist smoke and parity all passed. Parity remains **1034 total / 101
active / 933 mapped-pending**, coverage **0.0977**, dirty ledgers **0**,
errors `[]`.
- Other recorded boundaries remain unchanged: popup stacking/removal,
live-drag and multi-fragment previews, interior-leaf group splitting,
pure cross-pane pointer limits, detached visibility-instance mutation,
non-number `sortIndex`, no-arg `applyColumnState()` TypeError differences,
synthetic-focus active-item separation, action-callback `this`, Home/End as
an OG extension, mapped-pending size-to-fit/flex behavior and unsupported
enterprise surfaces. HTML icons stay safely escaped and tooltip DOM remains
an intentional implementation difference.

## 169. Round-161 nested reachability, chooser grid order and deferred menu open

- Every nested `MenuLayer` now receives the actual popup-host height cap, not
  only the depth-zero root. The shared ref registration uses the positioned
  parent's `clientHeight`, or `window.innerHeight` for a static parent, while
  retaining the existing vertical scrolling and border-box sizing. Body-host
  diagnostics exposed a second overflow: a 700px child opened below its parent
  still extended past the viewport. Child-only viewport fitting now runs after
  actual layout and clamps the transformed top to the remaining viewport
  height. The obsolete fixed `innerHeight - 200` estimate is gone. Unmodified
  AGY probe5 is functionally aligned for default-host depth 1, body-host
  depth 1, depth 2 and the short control: the last item is reachable and its
  action fires. Absolute coordinates and row metrics still differ, so the
  aggregate geometry JSON is not claimed as an exact match.
- For definition-based chooser trees, initial rendering and live store
  subscriptions now follow grid order by default. Each node is ranked by the
  minimum leaf order in its subtree; recursion reorders leaves within groups
  and whole groups while preserving group membership and definition-order
  ties. Unknown leaves sort after known columns. `suppressSyncLayoutWithGrid:
  true` freezes this ordering from either API params or launcher
  `columnChooserParams`, and explicit array `columnLayout` keeps its existing
  projection/freeze behavior. Calling the resolver without an order preserves
  the original full-tree reference for existing consumers and tests.
- Same-turn `showColumnMenu` after `setColumnsVisible`, `applyColumnState` or
  reactive column addition no longer requires the header DOM to be committed
  synchronously. On a mounted root, a visible known column whose header is
  absent gets an rAF retry, initially plus at most three subsequent frames;
  every attempt rechecks the id, store presence, hidden state and root. An
  unattached root remains a synchronous no-op. Another show/open/chooser or
  explicit dismiss cancels stale work. `hideMenu()` does not cancel a pending
  open when no menu is open, matching REF's final open state for same-tick
  `showColumnMenu('c'); hidePopupMenu()`. Switching to another menu or chooser
  still differs where REF stacks/reenters popups; that remains `PC3`/`PC6`.
- Added `chooser-order-round161.test.ts` (**3 tests**) and
  `column-menu-round161-nested-chooser-sync.spec.ts` (**196 lines**, **10
  dual-host cases**). The browser cases cover all host/depth variants, flat
  move/reset, grouped leaf/group reordering, API and colDef suppression, and
  five same-turn open/hide sequences. Focused browser passed **10/10**; all
  core/compat column-menu Vitest passed **71 files / 502 tests**, and historical
  pointer/state/keyboard/provider/popup controls passed **53/53**. Setup starts
  each variant from `about:blank` to avoid OG hash-route state leakage.
- ESLint, TypeScript/build, page generation and `git diff --check` passed.
  Gzip is **44998/9688 B**, within **45000/10000 B**; these size-limit numbers
  cover main entries only. `menu-feature.ts` remains **350 lines**,
  `menu-popup.tsx` **348**, and `chooser-tree-state.ts` **303**, with no
  `max-lines` increase.
- Final complete 3-worker M7 gate passed: `ok:true`; Vitest **182 files /
  1647 tests**, product browser **139/139**, vendor provenance **2/2**, and
  differential conformance **1395 passed / 0 failed / 0 flaky / 0 skipped** in
  **12.9 minutes**. Release docs, ESLint, TypeScript/build, size, DAG,
  dead-code, isolated npm pack, compat-dist smoke and parity all passed.
  Parity remains **1034 total / 101 active / 933 mapped-pending**, coverage
  **0.0977**, dirty ledgers **0**, errors `[]`.
- Other recorded boundaries remain unchanged, including popup stacking,
  load-dependent chooser initial focus, live-drag and multi-fragment previews,
  interior-leaf group splitting, pure cross-pane pointer limits, detached
  visibility-instance mutation, non-number `sortIndex`, no-arg
  `applyColumnState()` TypeError differences, synthetic-focus active-item
  separation, action-callback `this`, Home/End as an OG extension,
  mapped-pending size-to-fit/flex behavior and unsupported enterprise
  surfaces. HTML icons stay safely escaped and tooltip DOM remains an
  intentional implementation difference.

## 170. Round-162 root-menu viewport fit, offscreen reveal and split fragments

- Body-host root menus now use viewport-height fitting after layout. Unlike
  child layers, the root positioning element itself has zero height while its
  menu is absolutely positioned, so the clamp falls back to the first child's
  measured height when the layer rect height is zero. Unmodified AGY probe4
  confirms reachable and clickable 30- and 22-item root menus: OG settles at
  `top:0`, `bottom:700`, and the final actions fire. The five-item control and
  default-host 30-item control remain functional. Absolute default-host
  coordinates and row metrics still differ and are not parity claims.
- `showColumnMenu` now reveals a known visible column before delegating to the
  existing bounded header retry. Hidden and unknown columns do not scroll,
  field-key resolution and non-string column-object forwarding are preserved,
  and the reveal uses the current horizontal virtualization path. The
  unmodified probe now matches right-edge `c14`, left-edge `c0` after scrolling
  right, and the in-view `c1` control, including events, action and close.
- Default definition-based chooser order no longer keeps a whole group merged
  when grid leaves from another definition group intervene. The compat seeder
  exposes an optional order projection consumed by core. It walks current grid
  order and then unranked leaves in definition DFS order, carrying each leaf's
  ancestor chain. A trailing group is reused only when the complete ancestor
  prefix is unchanged from the preceding leaf; otherwise a new fragment is
  created at the appropriate level. Thus `[a,d,b,c]` renders
  `G1(a),G2(d),G1(b),G2(c)`, and nested `[c,a,b,d]` keeps one `Outer` while
  rendering `Inner2(c),Inner1(a,b),Inner2(d)`.
- The first occurrence of each group keeps its original tree id. Later
  fragments receive collision-checked `#n` ids, while label, definition
  `groupId`, children and lock data are copied from the source node. Group
  toggles and search therefore operate only on the selected fragment, and
  expansion reconciliation retains a definition identity across fragments.
  Explicit array `columnLayout`, frozen/suppressed synchronization, and other
  seeders retain their prior behavior; core falls back to its old min-rank
  sorter when the dialect hook is absent.
- Added **8 focused Vitest tests** across `chooser-split-round162.test.ts`
  (4), `column-menu-reveal-round162.test.ts` (3) and
  `chooser-order-hook-round162.test.ts` (1), plus
  `column-menu-round162-viewport-split.spec.ts` (**205 lines**, **10 dual-end
  cases**). Coverage includes 30/22/5 root-menu actions, both offscreen reveal
  directions and an in-view control, live/fresh two-level fragments and
  fragment-local hide, suppression control, and three-level nesting. The new
  spec passed **10/10**, combined round161+162 browser controls passed
  **20/20**, and all core/compat column-menu Vitest passed **71 files / 488
  tests**.
- ESLint, TypeScript/build, page generation, dead-code and `git diff --check`
  passed. Gzip remains **44998/9688 B**, within **45000/10000 B**; these are
  main-entry measurements only. `column-seeder.ts` is **285 lines**,
  `column-state-api.ts` **200**, `chooser-tree-state.ts` **304**,
  `menu-popup.tsx` **348**, and no `max-lines` limit changed.
- Complete 3-worker M7 gate passed: `ok:true`; Vitest **185 files / 1655
  tests**, product browser **139/139**, vendor provenance **2/2**, and
  differential conformance **1405 passed / 0 failed / 0 flaky / 0 skipped** in
  **13.1 minutes**. Release docs, ESLint, coverage, TypeScript/build, size,
  DAG, dead-code, isolated npm pack, compat-dist smoke and parity all passed.
  Parity remains **1034 total / 101 active / 933 mapped-pending**, coverage
  **0.0977**, dirty ledgers **0**, errors `[]`.
- Carried boundaries are unchanged: resize-dependent popup `maxHeight`
  recomputation, popup stacking/reentrancy (`PC3`/`PC6`), load/timing-dependent
  chooser initial focus, live-drag and multi-fragment previews, `GD1`
  interior-leaf header grouping, pure cross-pane pointer limits, detached
  visibility-instance mutation, non-number `sortIndex`, no-arg
  `applyColumnState()` TypeError differences, synthetic-focus/action-`this`
  separation, selector counts, mapped-pending size-to-fit/flex behavior and
  unsupported enterprise surfaces.

## 171. Round-163 deferred replacement opens and fragment expansion state

- An offscreen `showColumnMenu(target)` first reveals the target and then waits
  for its virtualized header. Scrolling the old anchor out of the header window
  disconnects that anchor; the guard still closes the stale menu, but its
  dismissal now preserves an already queued deferred target open. Explicit
  `hideMenu()`, another open/chooser request and ordinary dismissal still cancel
  stale work. Unmodified AGY probe4 confirms `c0 -> c14`, `c14 -> c0` and
  button-open `c0 -> c14` now open the target in view and run its action on OG.
  The probe's aggregate F1 comparison still includes the carried in-view
  `c0 -> c1` stacking difference (`PC3`/`PC6`), not this lifecycle defect.
- Grid-ordered chooser output marks every fragment of a definition that
  actually split into multiple groups with an internal `splitFragment` flag.
  Expansion reconciliation uses that marker only for strict leaf-subset
  operations. A 1-to-N split broadcasts the old group's expanded or collapsed
  state to every fragment, including unkeyed groups, contracted chooser mode and
  nested ancestors. An N-to-1 merge assigns the merged group the last matching
  old fragment's state, so the trailing fragment wins after the user collapses
  only one fragment. Explicit replacement definitions that merely share a
  label retain the historical exact-peer, height and occurrence matching; their
  old regression assertions were not changed.
- Added **11 focused Vitest tests**: 7 in
  `chooser-fragments-round163.test.ts`, 2 in
  `menu-feature-deferred-round163.test.ts` and 2 in
  `chooser-fragment-marker-round163.test.ts`. All core/compat column-menu
  Vitest passed **74 files / 499 tests**. The new
  `column-menu-round163-deferred-fragments.spec.ts` is **158 lines / 14
  dual-host cases** covering both reveal directions and button entry, keyed and
  unkeyed split/merge, contract mode, first/trailing collapse precedence and
  nested groups. It passed **14/14**; combined round161+162+163 browser controls
  passed **34/34**, and historical round45/47 explicit-same-label controls also
  passed.
- ESLint, TypeScript/build, page generation, dead-code and `git diff --check`
  passed. Main-entry gzip remains **44998/9688 B** within **45000/10000 B**;
  these measurements exclude independent menu chunks. `menu-feature.ts` stays
  **350 lines**, `chooser-expansion.ts` is **185**, compat `column-seeder.ts`
  **290**, and no lint ceiling changed.
- Complete 3-worker M7 gate passed: `ok:true`; Vitest **188 files / 1666
  tests**, product browser **139/139**, vendor provenance **2/2**, and
  differential conformance **1419 passed / 0 failed / 0 flaky / 0 skipped** in
  **13.2 minutes**. Release docs, ESLint, coverage, TypeScript/build, size,
  DAG, dead-code, isolated npm pack, compat-dist smoke and parity all passed.
  Parity remains **1034 total / 101 active / 933 mapped-pending**, coverage
  **0.0977**, dirty ledgers **0**, errors `[]`.
- Carried boundaries are unchanged: resize-dependent popup `maxHeight`
  recomputation, popup stacking/reentrancy (`PC3`/`PC6`), same-tick show then
  move reveal timing, load/timing-dependent chooser initial focus, live-drag
  and multi-fragment previews, `GD1` interior-leaf grouping, pure cross-pane
  pointer limits, detached visibility-instance mutation, non-number
  `sortIndex`, no-arg `applyColumnState()` TypeError differences,
  synthetic-focus/action-`this` separation, selector counts, mapped-pending
  size-to-fit/flex behavior and unsupported enterprise surfaces.

## 172. Round-164 continuing fragment families and non-scroll anchor unmounts

- Expansion reconciliation now treats an existing split definition as a
  continuing family, not only at the instant of a strict 1-to-N or N-to-1
  subset transition. Every unconsumed old fragment in the matching family
  contributes to the trailing state, and every corresponding new fragment
  inherits that state after another split, partial merge, leaf transfer,
  unrelated move, or removal through updated definitions. This matches the
  reference's trailing-fragment rule even when occurrence indices change or
  the final output is no longer marked as split.
- Grid-ordered outputs carry an internal source-definition `fragmentFamily`
  alongside the round163 split marker. It distinguishes disjoint unkeyed
  same-label peers. For keyed groups the definition id remains sufficient;
  for unkeyed groups the family is the source tree node id, so splitting one
  `M(a,b)` peer does not consume `M(c,d)`. Families also require overlapping
  leaves when linking old and new outputs, preventing unrelated replacement
  groups from being swept into a continuing family. Explicit same-label
  definition replacement and historical matching remain unchanged outside
  marked fragment sequences.
- `guardMenuAnchor` records the horizontal scroll position at attach time.
  A disconnected header dismisses the stale menu only after that position
  changes, preserving the existing scroll-away behavior. Pinning/unpinning
  or moving the open column can unmount its virtualized header without any
  horizontal scroll; both hosts now keep the offscreen menu open, emit no
  false `columnMenuVisibleChanged(false)`, and run the target action on
  click. Small and large real scroll controls still match.
- Added **11 focused Vitest tests**: 8 in
  `chooser-families-round164.test.ts`, 2 in
  `chooser-fragment-family-round164.test.ts`, and one additional
  non-scroll-unmount case in `menu-anchor-guard.test.ts`. All core/compat
  column-menu Vitest passed **76 files / 510 tests**. The new
  `column-menu-round164-families-anchor.spec.ts` is **161 lines / 16
  dual-host cases** covering keyed and unkeyed 2-to-3 splits, partial merges,
  leaf transfer, unrelated moves, leading/trailing definition removal and
  both pin/order anchor lifecycles. It passed **16/16**; combined
  round161–164 browser controls passed **50/50**. Unmodified AGY probes 1,
  4 and 5 finished with every scenario `MATCH`; probe2's P3 and P5 matched,
  while its aggregate P1/P2/P4 differences remain the recorded stacking,
  event-order and reentrancy boundaries.
- ESLint, TypeScript/build, page generation, dead-code and `git diff --check`
  passed. Main-entry gzip remains **44998/9688 B** within **45000/10000 B**;
  these measurements exclude independent menu chunks.
  `chooser-expansion.ts` is **198 lines**, compat `column-seeder.ts` **295**,
  `menu-anchor-guard.ts` **22**, and no lint ceiling changed.
- Complete 3-worker M7 gate passed: `ok:true`; Vitest **190 files / 1677
  tests**, product browser **139/139**, vendor provenance **2/2**, and
  differential conformance **1435 passed / 0 failed / 0 flaky / 0 skipped**
  in **13.4 minutes**. Statements/branches/functions/lines coverage remained
  **99.2/97.23/98.85/99.2%**. Release docs, ESLint, TypeScript/build, size,
  DAG, dead-code, isolated npm pack, compat-dist smoke and parity all passed.
  Parity remains **1034 total / 101 active / 933 mapped-pending**, coverage
  **0.0977**, dirty ledgers **0**, errors `[]`.
- Carried boundaries are unchanged: resize-dependent popup `maxHeight`
  recomputation, popup stacking/reentrancy (`PC3`/`PC6`), same-tick show then
  move reveal timing, suppressed-chooser initial focus, live-drag and
  multi-fragment previews, `GD1` interior-leaf grouping, pure cross-pane
  pointer limits, detached visibility-instance mutation, non-number
  `sortIndex`, no-arg `applyColumnState()` TypeError differences,
  synthetic-focus/action-`this` separation, selector counts, mapped-pending
  size-to-fit/flex behavior and unsupported enterprise surfaces.

## 173. Round-165 anchor rebinding and unmarked merged families

- The anchor guard now tracks the current header element rather than retaining
  the element captured at menu open. After a pin/order-induced unmount it
  requeries the same OpenGrid column id and rebinds when a replacement header
  mounts. It also tracks the last observed horizontal scroll position and
  connectivity state, so a later unrelated scroll cannot retroactively turn
  an earlier non-scroll detach into a scroll-away dismissal. Real scroll-away
  of a connected anchor still closes the menu, including after a remount.
- Unkeyed continuing families no longer require identical subtree height when
  both old and new outputs carry the same source family. This preserves the
  collapsed state of a direct-leaf trailing fragment in a mixed-depth nested
  group and broadcasts it to the deeper fragment. When a definition update
  renames and merges the family, the new group has no split marker; an
  exact-leaf-union fallback links only that complete merged output to the old
  family. Disjoint unkeyed peers and unrelated replacements remain excluded.
- Added **5 focused reconciliation tests** in
  `chooser-families-round165.test.ts` and expanded the anchor guard suite to
  **4 tests**, including replacement rebinding and delayed scrolling. All
  core/compat column-menu Vitest passed **77 files / 516 tests**. The new
  `column-menu-round165-anchor-rename.spec.ts` has **12 dual-host cases**:
  remount then scroll, detached then scroll, real scroll-away, mixed-depth
  split/merge and rename-and-merge. It passed **12/12**; combined
  round161–165 browser controls passed **62/62**.
- Unmodified AGY probe5 scenarios I1a–I1d all match. Probe2 B2/B4/B5 match;
  B1's before/split1/trailing-toggle/merge steps match in both keyed and
  unkeyed variants. Its aggregate afterSplit2 still contains an additional
  terminal `Outer` output on OG. That structural over-fragmentation was
  present before this round's expansion change and is not claimed as fixed;
  B3 remains the recorded detached-layout-column mutation residual. F1's
  remaining aggregate difference is horizontal overscan at
  `scrollLeft = 400`, while the isolated anchor scenarios match.
- ESLint, TypeScript/build, page generation, dead-code and `git diff --check`
  passed. Main-entry gzip remains **44998/9688 B** within **45000/10000 B**;
  these measurements exclude independent menu chunks.
  `chooser-expansion.ts` is **208 lines**, `menu-anchor-guard.ts` **34**, and
  no lint ceiling changed.
- The first complete M7 attempt passed all static/build/pack checks but its
  wire step had **30 30-second browser timeouts** across unrelated historical
  specs on both hosts, with no behavior assertion failures. All 30 passed in
  a 3-worker `--last-failed` rerun. A second complete 3-worker M7 gate passed
  `ok:true`: Vitest **191 files / 1683 tests**, product browser **139/139**,
  vendor provenance **2/2**, and differential conformance **1447 passed /
  0 failed / 0 flaky / 0 skipped** in **13.4 minutes**. Coverage remained
  **99.2/97.23/98.85/99.2%**; release docs, ESLint, TypeScript/build, size,
  DAG, dead-code, isolated npm pack, compat-dist smoke and parity passed.
  Parity remains **1034 total / 101 active / 933 mapped-pending**, coverage
  **0.0977**, dirty ledgers **0**, errors `[]`.
- Other carried boundaries are unchanged: resize-dependent popup `maxHeight`
  recomputation, popup stacking/reentrancy (`PC3`/`PC6`), same-tick show then
  move reveal timing, suppressed-chooser initial focus, horizontal overscan,
  live-drag and multi-fragment previews, `GD1` interior-leaf grouping, pure
  cross-pane pointer limits, detached visibility-instance mutation, non-number
  `sortIndex`, no-arg `applyColumnState()` TypeError differences,
  synthetic-focus/action-`this` separation, selector counts, mapped-pending
  size-to-fit/flex behavior and unsupported enterprise surfaces.

## 174. Round-166 move-version attribution and leaf-changing renames

- The anchor guard now receives a column-order move version. A mutation that
  changes `scrollLeft` is treated as scroll-away only when no column move was
  committed since the previous observer delivery. This clears the stale
  scroll baseline after a settled 30px scroll and prevents a same-tick
  `scrollLeft = 30; moveColumns(...)` batch from being misclassified as
  scrolling. The version increments only in the move commit path, not on
  unrelated definition, pin or visibility updates, so a later genuine
  `scrollLeft = 1600` still closes after those updates. Round165 replacement
  header rebinding and the earlier-detach rule remain unchanged.
- The unmarked merged-family fallback no longer requires the old family leaf
  union and new leaf set to be exactly equal. It accepts a new group at the
  old family's maximum subtree height with at least one overlapping leaf,
  while retaining definition/source-family constraints and consumed-group
  bookkeeping. Renaming a split unkeyed group while deleting `c` or adding
  `e` now preserves the trailing collapsed state; disjoint same-label peers
  and nested children remain independently matched.
- Added **4 reconciliation tests** in
  `chooser-families-round166.test.ts` and one anchor regression for a prior
  small scroll followed by move. All core/compat column-menu Vitest passed
  **78 files / 521 tests**. The new
  `column-menu-round166-move-leaves.spec.ts` has **14 dual-host cases**:
  settled and same-tick small-scroll/move sequences, real scroll-away, a
  settled defs update followed by real scroll, rename with leaf removal or
  addition, and a disjoint peer control. It passed **14/14**; combined
  round161–165 browser controls passed **62/62**.
- Unmodified AGY probe4 F1a/F1b/F1c and F2a/F2b/F2c/F2d all match after the
  fix. Probe2 A1/A2/A3/A5/A7 also match in menu state, visibility events and
  action behavior after normalizing only the known `Pin Column▶` glyph
  difference. A6/F1d remain the intentional round165 behavior difference:
  after move-offscreen/back and header remount, REF keeps the menu because
  its listener remains tied to the destroyed header, while OpenGrid rebinds
  and closes on genuine later scroll-away. Minor focus restoration after a
  hidden-column action and chooser handoff remains a bounded residual.
- Correction to §173's B1 observation: round166 N1/N1b established that the
  apparent extra terminal `Outer` after split2 was REF chooser vertical
  viewport virtualization, not OpenGrid structural over-fragmentation. Both
  hosts expose the same five top-level groups and leaf memberships when
  collapsed; no product structure change was warranted for that aggregate.
- ESLint, TypeScript/build and `git diff --check` passed. Main-entry gzip
  remains **44998/9688 B** within **45000/10000 B**, excluding independent
  menu chunks. `chooser-expansion.ts` is **212 lines**,
  `menu-anchor-guard.ts` **39**, `column-state-store.ts` remains **350**,
  and no lint ceiling changed.
- Complete 3-worker M7 gate passed on the first attempt: `ok:true`; Vitest
  **192 files / 1688 tests**, coverage **99.2/97.23/98.85/99.2%**, product
  browser **139/139**, vendor provenance **2/2**, and differential
  conformance **1461 passed / 0 failed / 0 flaky / 0 skipped** in
  **13.5 minutes**. Release docs, ESLint, TypeScript/build, size, DAG,
  dead-code, isolated npm pack, compat-dist smoke and parity passed.
  Parity remains **1034 total / 101 active / 933 mapped-pending**, coverage
  **0.0977**, dirty ledgers **0**, errors `[]`.
- Other carried boundaries are unchanged: resize-dependent popup `maxHeight`
  recomputation, popup stacking/reentrancy (`PC3`/`PC6`), same-tick show then
  move reveal timing, suppressed-chooser initial focus, horizontal overscan,
  live-drag and multi-fragment previews, `GD1` interior-leaf grouping, pure
  cross-pane pointer limits, detached visibility-instance mutation, non-number
  `sortIndex`, no-arg `applyColumnState()` TypeError differences,
  synthetic-focus/action-`this` separation, selector counts, mapped-pending
  size-to-fit/flex behavior and unsupported enterprise surfaces.

## 175. Round-167 open-column order attribution and family ownership

- Round166's global move counter was too broad in both directions. An
  unrelated offscreen move could advance it without a header mutation, making
  the next real scroll-away look move-related and leaving the menu open.
  `applyColumnState({applyOrder:true})` bypassed `commitMoved`, so a small
  settled scroll followed by an order move was instead treated as scroll-away
  and closed the menu before its action could run. The guard now tracks only
  the open column's own full-order index. Any API, UI, reset or definition
  order operation that changes that index suppresses retroactive scroll
  attribution; unrelated moves do not. The separate move-version state was
  removed, and replacement-header rebinding/earlier-detach behavior remains.
- The unmarked continuing-family fallback now excludes a candidate that
  overlaps another unconsumed old group with the same definition id and label.
  This prevents a split source family from collapsing an unsplit peer that
  receives a transferred leaf, with or without renaming the source. A new
  flattened group can also inherit the old trailing collapse when it covers
  the old family leaf union and its height matches one old family fragment;
  maximum family height alone had excluded nested-family flattening.
- Added **3 reconciliation cases** in
  `chooser-families-round167.test.ts` (the peer case runs with and without
  rename) and one unrelated-offscreen-move anchor regression. All core/compat
  column-menu Vitest passed **79 files / 525 tests**. The new
  `column-menu-round167-move-peer.spec.ts` has **14 dual-host cases** covering
  unrelated moves followed by real scroll, settled and same-tick
  scroll/applyOrder moves, peer transfer with and without rename, and nested
  flattening. It passed **14/14**; combined round161–166 controls passed
  **76/76**.
- The first browser run's six chooser failures were driver-only: Node helper
  functions were referenced inside `page.evaluate`. Defs are now passed
  explicitly and same-tick scroll/order setup shares one evaluation; no
  behavioral expectation changed. Unmodified AGY probe4 after the rebuild
  matches F1b/F1c/F1d and F2a–F2d. F1a has the same close and visibility event
  on both sides, with only the carried maximum-scroll clamp difference
  (`1602` REF versus `1618` OG). F1e remains the known remounted-header
  listener/rebind residual, not a new defect.
- ESLint, TypeScript/build, page generation and `git diff --check` passed.
  Main-entry gzip remains **44998/9688 B** within **45000/10000 B**, excluding
  independent menu chunks. `chooser-expansion.ts` is **217 lines**,
  `menu-anchor-guard.ts` **39**, and `column-state-store.ts` remains **350**;
  no lint ceiling changed.
- Complete 3-worker M7 gate passed: `ok:true`; Vitest
  **193 files / 1692 tests**, coverage **99.2/97.23/98.85/99.2%**, product
  browser **139/139**, vendor provenance **2/2**, and differential
  conformance **1475 passed / 0 failed / 0 flaky / 0 skipped** in
  **13.6 minutes**. Release docs, ESLint, TypeScript/build, size, DAG,
  dead-code, isolated npm pack, compat-dist smoke and parity passed.
  Parity remains **1034 total / 101 active / 933 mapped-pending**, coverage
  **0.0977**, dirty ledgers **0**, errors `[]`.
- Other carried boundaries are unchanged: resize-dependent popup `maxHeight`
  recomputation, popup stacking/reentrancy (`PC3`/`PC6`), same-tick show then
  move reveal timing, suppressed-chooser initial focus, horizontal overscan,
  live-drag and multi-fragment previews, `GD1` interior-leaf grouping, pure
  cross-pane pointer limits, detached visibility-instance mutation, non-number
  `sortIndex`, no-arg `applyColumnState()` TypeError differences,
  synthetic-focus/action-`this` separation, selector counts, mapped-pending
  size-to-fit/flex behavior and unsupported enterprise surfaces.

## 176. Round-168 visible-order anchors and competing family claims

- Round167's full-order index still counted hidden columns. Moving a hidden
  column before the open column changed that index without a header mutation;
  the next genuine scroll was then misclassified as an open-column move and
  the menu stayed open. Removing a preceding hidden column had the same
  effect. The guard now compares the open column's position in `visibleOrder()`,
  while visible moves and `applyOrder` retain round167 behavior.
- Pinned scrolling also advanced the center-scroll baseline even though the
  pinned anchor remained mounted. Unpinning into an already-scrolled center
  therefore looked like an unchanged scroll and skipped dismissal. The guard
  now records `scrollLeft` only while the current anchor is unpinned. Left and
  right pinning close after that transition, and unpinning at unchanged
  scroll position still keeps an actionable menu open.
- Continuing-family ownership now protects a candidate claimed by another
  unconsumed peer regardless of that peer's current label. The exclusion also
  applies through the same-definition path, preventing duplicate unkeyed
  labels and duplicate `groupId` peers from inheriting the source family's
  collapsed state. Nested descendants contained by the old family leaf union
  remain eligible for flattening. In the two-family leaf-swap sequence, both
  new groups are no longer assigned to the first trailing fragment; positional
  ownership preserves `G1_New=true` and `G2_New=false`.
- Added **4 reconciliation cases** in
  `chooser-families-round168.test.ts` (duplicate peer variants run as two
  parameterized cases) and **2 pinned-unpin anchor controls**. All core/compat
  column-menu Vitest passed **80 files / 531 tests**. The new
  `column-menu-round168-visible-peer.spec.ts` passed **18/18 dual-host cases**;
  combined round161–167 controls passed **90/90**.
- Unmodified AGY r168 probe4 after rebuild matches F1a–F1c, F1e, F1f and
  F2a–F2c. F1d remains the known remounted-header listener/rebind residual;
  F2e did not establish a REF search interaction; K7 differs only in the
  carried submenu glyph. Probe2 C1–C4 match the post-update expansion and leaf
  visibility. C4's remaining raw `before` JSON difference is REF vertical
  virtualization omitting a mounted fragment row, not a different collapse
  state. C5 remains the detached `columnLayout` label residual and C6 is a
  probe selector failure.
- ESLint, TypeScript/build, page generation and `git diff --check` passed.
  Main-entry gzip remains **44998/9688 B** within **45000/10000 B**, excluding
  independent menu chunks. `chooser-expansion.ts` is **218 lines**,
  `menu-anchor-guard.ts` **39**, `menu-feature.ts` and
  `column-state-store.ts` remain **350**, and no lint ceiling changed.
- Complete 3-worker M7 gate passed: `ok:true`; Vitest
  **194 files / 1698 tests**, coverage **99.2/97.23/98.85/99.2%**, product
  browser **139/139**, vendor provenance **2/2**, and differential
  conformance **1493 passed / 0 failed / 0 flaky / 0 skipped** in
  **13.7 minutes**. Release docs, ESLint, TypeScript/build, size, DAG,
  dead-code, isolated npm pack, compat-dist smoke and parity passed.
  Parity remains **1034 total / 101 active / 933 mapped-pending**, coverage
  **0.0977**, dirty ledgers **0**, errors `[]`.
- Other carried boundaries are unchanged: resize-dependent popup `maxHeight`
  recomputation, popup stacking/reentrancy (`PC3`/`PC6`), same-tick show then
  move reveal timing, suppressed-chooser initial focus, horizontal overscan,
  maximum-scroll clamp, live-drag and multi-fragment previews, `GD1`
  interior-leaf grouping, pure cross-pane pointer limits, detached
  visibility-instance mutation, non-number `sortIndex`, no-arg
  `applyColumnState()` TypeError differences, synthetic-focus/action-`this`
  separation, selector counts, mapped-pending size-to-fit/flex behavior and
  unsupported enterprise surfaces.

## 177. Round-169 initial pinned baseline, keyed succession and locked search

- A menu opened on an already-pinned column initialized its scroll baseline
  from the current center `scrollLeft`. If the center had already been
  scrolled before opening, later unpinning produced no delta and the detached
  menu stayed actionable. The initial baseline is now zero for a pinned
  anchor and the current center position otherwise; pinned updates, visible
  movement and requery rules are unchanged.
- Duplicate `groupId` families still used per-fragment occurrence numbering,
  and a later continuing family could claim its own state before an earlier
  removed family's position was resolved. Reconciliation now groups old and
  new nodes by definition and fragment family. Only when the old family count
  exceeds the new count, each remaining family inherits the corresponding old
  family's trailing expansion state in position order. Equal family counts
  do not displace continuing peers, preserving round168 F2c and round163
  leading/trailing merge behavior.
- For a search matching only `lockVisible: true` leaves, the group checkbox
  has no actionable visibility targets and starts visually unchecked. The
  visibility planner retains its original contract: `ChooserTreeState` detects
  a non-empty search with an unchanged hidden set and flips the manual
  override direction. Both ordinary and layout choosers therefore toggle the
  rendered checkbox without changing actual visibility. Actionable unlocked
  searches still hide or reveal leaves and store no ordinary override.
- Added **4 family-succession cases**, **3 locked-search cases** and an
  initially pinned zero/nonzero-scroll anchor parameterization. The new
  `column-menu-round169-initial-lock.spec.ts` contains **12 dual-host cases**.
  Final focused controls passed **8 files / 47 tests**, the complete Vitest
  suite passed **196 files / 1707 tests**, and combined round161–169 browser
  regressions passed **120/120**.
- Unmodified AGY r169 probe4 after the final rebuild matches F1a/F1b, F1c/F1d
  and F2a–F2f. Probe6 S1/S2/S3 all match, covering leading-fragment
  succession, ordinary locked-only search and the stale pinned-menu action.
  F1e remains the known remounted-header listener/rebind residual; older
  probe2 C4/C5/C6 raw virtualization, detached-layout and unsettled-search
  observations were not treated as new product defects.
- ESLint, TypeScript/build, page generation and `git diff --check` passed.
  Main-entry gzip remains **44998/9688 B** within **45000/10000 B**. The final
  search fix leaves `column-chooser.ts` unchanged from round168 and keeps the
  no-op override logic in `chooser-tree-state.ts`. `chooser-expansion.ts` is
  **240 lines**, `chooser-tree-state.ts` **306**, and no lint ceiling changed.
- Complete 3-worker M7 gate passed: `ok:true`; Vitest
  **196 files / 1707 tests**, coverage **99.2/97.23/98.85/99.2%**, product
  browser **139/139**, vendor provenance **2/2**, and differential
  conformance **1505 passed / 0 failed / 0 flaky / 0 skipped** in
  **13.9 minutes**. Release docs, ESLint, TypeScript/build, size, DAG,
  dead-code, isolated npm pack, compat-dist smoke and parity passed.
  Parity remains **1034 total / 101 active / 933 mapped-pending**, coverage
  **0.0977**, dirty ledgers **0**, errors `[]`.
- Other carried boundaries are unchanged: remounted-header listener
  ownership, resize-dependent popup `maxHeight` recomputation, popup
  stacking/reentrancy (`PC3`/`PC6`), same-tick show then move reveal timing,
  suppressed-chooser initial focus, horizontal overscan, maximum scroll
  clamp, live-drag and multi-fragment previews, `GD1` interior-leaf grouping,
  pure cross-pane pointer limits, detached visibility-instance mutation,
  non-number `sortIndex`, no-arg `applyColumnState()` TypeError differences,
  synthetic-focus/action-`this` separation, selector counts, mapped-pending
  size-to-fit/flex behavior and unsupported enterprise surfaces.

## 178. Round-170 keyed reorder, override invalidation and live layout locks

- Temporary searched-group checkbox state survived ordinary visibility and
  definition changes. After a locked leaf was unlocked and hidden, the stale
  direction could suppress the next real reveal and its `columnVisible` event;
  hiding an unrelated sibling likewise left the old checked state rendered.
  Ordinary chooser sync now clears temporary overrides when the hidden set or
  resolved tree changes. Layout choosers retain targeted lock-refresh cleanup.
  Select All also clears overrides and pushes the result to the popup even
  when its actual visibility write is a no-op.
- Keyed-family positional succession previously required the old family count
  to exceed the new count. Equal-count G1/G2 swaps and G0 prepending ahead of
  split G1 bound expansion to the wrong position. Positional matching now runs
  whenever either side has multiple families, for the shared prefix of old and
  new family positions. Single-family semantic matching is unchanged.
- In `columnLayout`, changing a searched leaf to `lockVisible: true` may leave
  the frozen rendered lock snapshot checked while the live visibility planner
  has no actionable target. A no-op search toggle now derives the next manual
  direction from the actual rendered group checkbox rather than an undefined
  prior direction, matching the first-click false and second-click true
  sequence without changing real visibility.
- Added **2 family-succession** and **5 override-lifecycle** unit cases plus
  **14 dual-host browser cases**. All new browser cases passed; complete
  Vitest passed **198 files / 1714 tests**, and combined round161–169 controls
  passed **120/120**. Unmodified AGY r170 probe1/probe4 matched **13/13**
  scenarios after the final rebuild.
- ESLint, TypeScript/build, page generation and `git diff --check` passed.
  Main-entry gzip remains **44998/9688 B** within **45000/10000 B**.
  `chooser-expansion.ts` is **241 lines**, `chooser-tree-state.ts` **316**,
  and `menu-feature.ts` remains **350**; no lint ceiling changed.
- Complete 3-worker M7 gate passed: `ok:true`; coverage
  **99.2/97.23/98.85/99.2%**, product browser **139/139**, vendor provenance
  **2/2**, and differential conformance **1519 passed / 0 failed / 0 flaky /
  0 skipped** in **14.0 minutes**. Release docs, ESLint, TypeScript/build,
  size, DAG, dead-code, isolated npm pack, compat-dist smoke, wire and parity
  passed. Parity remains **1034 total / 101 active / 933 mapped-pending**,
  coverage **0.0977**, dirty ledgers **0**, errors `[]`.
- The carried residual boundaries from §177 remain unchanged, including
  remounted-header listener ownership, resize geometry, popup reentrancy,
  focus restoration, virtual-row mount differences, scroll overscan/clamp,
  live-drag previews, detached visibility-instance mutation and unsupported
  enterprise or mapped-pending sizing surfaces.

## 179. Round-171 independent PASS and shifted-index REF scroll ownership

- AGY round171 returned `PASS` against `c063ca2`; no source or test fix was
  indicated. Compound chooser batches matched for unrelated family moves,
  layout visibility/lock/rename updates, search changes, repeated Select All,
  expand/collapse all, collapsed locked groups, three-family rotation, nested
  duplicate groups and suppressed layout synchronization.
- Anchor and keyboard controls also matched for preceding-column hide or
  prepend with same-tick scroll, wide group headers, same-colId definition
  replacement, later pinned-column changes, all-disabled menu items,
  reentrant chooser close from `onColumnVisible`, search keyboard sequences,
  suppressed-close visibility actions and combined action/submenu items.
- A bounded REF-specific scroll-dismissal boundary was recorded: after a
  preceding column shifts the open column's center-pane index through pin,
  visibility or move, REF can retain its popup on a later separate-tick
  scroll-away even when the header and button DOM nodes remain identical and
  unmount on scroll. OpenGrid closes on that real scroll-away. This is not an
  OpenGrid defect and joins the carried stale/detached REF listener residual.
- Main-session reruns of all seven unchanged r171 scripts reproduced the
  reported matched controls and classified differences. The C5 virtual-row
  click timeout was superseded by E3, and E5's REF pointer interception was
  superseded by keyboard case M4. Wrong-menu API variants in the first
  keyboard probes were replaced by clean `getColumnMenuItems` controls.
- No product code, tests, fixtures, limits or parity ledger entries changed
  in this round. The verified baseline remains the round170 M7 PASS:
  **198 files / 1714 tests**, differential **1519/1519**, coverage
  **99.2/97.23/98.85/99.2%**, parity **1034/101/933**, coverage **0.0977**,
  dirty ledgers **0**, errors `[]`.

## 180. Round-172 independent PASS and controlled-checkbox rendering boundary

- AGY round172 returned `PASS` against `bc585ab`; no confirmed product defect
  or source/test fix was indicated. Its focused Vitest run passed **5 files /
  32 tests**. Main-session sequential reruns of all five unchanged r172
  probes reproduced the matched controls and classified differences.
- Chooser matches covered duplicate colIds in layout and definitions,
  all-locked Select All from visible and hidden starting states, collapsed
  nested descendants, leaf moves during active search, rapid pre-debounce
  search changes with visibility updates, and nested locked-only group
  toggles. Unkeyed same-header groups retained collapse state across a leaf
  order swap, and locked-to-unlocked layout behavior matched.
- All six anchor cases matched for same-tick scroll away/back, multi-mutation
  batches, pinned-lane changes, pin plus sort, hide/pin/reshow ownership and
  duplicate-colId definition replacement. Immediate search Escape, empty or
  separator-only submenus, actions moving or removing the open column,
  disabled parents with enabled submenus and zero-match keyboard handling
  also matched in their observable behavior.
- `D3` adds a bounded rendering distinction rather than a visibility defect:
  after a `columnLayout` leaf changes from unlocked to locked with no real
  visibility change, clicking its checkbox produces `hidden: []`, Select All
  checked and no visibility event on both sides. REF's uncontrolled checkbox
  nevertheless flips to visually unchecked after the no-op call, while OG's
  controlled checkbox remains checked from actual visibility. Do not refile
  the bare visual flip without a distinct state or action consequence.
- `H1a/H1b` reproduce detached old-column layout mutation. `K2a/K4` and
  `R1`–`R4` reproduce carried offscreen reveal ordering and programmatic
  single-versus-stacked popup replacement, including the chooser/dialog
  remaining alongside REF's replacement menu. `K1a/K3a/K3b/K3c` differ only in
  host text or decorations while menus, focus, order, sorting, actions and
  events match.
- No product code, tests, fixtures, limits or parity ledger entries changed.
  No full M7 gate was rerun for this documentation-only round; the latest
  complete gate remains the round170 PASS recorded in §178.

## 181. Round-173 remounted-header identity and expansion override fixes

- AGY round173 returned `CHANGES-NEEDED` against `f53ec8c`, with three
  reproducible defects. The main session first reproduced `D1/D2/D6`,
  `V1a/V2/V3a/V3b` with the unchanged probes, then fixed all three and reran
  the same scripts. `V1a/V1b/V2/V3a/V3b` and `D1/D2/D3/D5/D6/D7/D8` matched;
  `D4` retained only the known contextmenu event-log distinction.
- After hide/show replaced the open column's header, the old detached anchor
  no longer proved ownership of its live menu button. OpenGrid dismissed the
  popup without suppressing the subsequent click and reopened the menu. The
  fix recognizes the button inside the live replacement header found by
  escaped column identity within the close surfaces, preserving ordinary
  outside-button behavior.
- The same detached restore target made Escape or Sort close onto `BODY`.
  Popup-layer focus restoration now uses the original connected target when
  possible and otherwise focuses the live replacement column header. This is
  distinct from the carried hidden-column and chooser-handoff focus boundaries.
- A no-op group toggle during locked-only search records transient checked
  state. Expanding or collapsing that group now clears `groupOverrides` and
  pushes the cleared map with the next expansion set, matching REF's
  recomputed checkbox and subsequent toggle direction without changing the
  visibility planner.
- Added **3** anchor-identity and **1** expansion-override unit cases plus a
  **12-case dual-host** browser spec for API/button own-button toggles,
  Escape/Sort focus restoration, and expand/collapse after no-op search
  toggles. The new browser spec passed **12/12**; column-menu Vitest passed
  **86 files / 551 tests**, complete Vitest **200 files / 1718 tests**, and
  historical round161–170 browser controls **134/134**.
- Sequential adjacent probes retained only classified differences: C3's REF
  virtual-row omission in `before`, L1's stale REF scroll-close listener, and
  host text/icon/decorative header content in keyboard cases. Their menus,
  focus roles/state, visibility, pin/sort/actions and events matched.
- Complete 3-worker M7 gate: **PASS**, `ok:true`; coverage statements
  **99.2%**, branches **97.23%**, functions **98.85%**, lines **99.2%**;
  product browser **139/139**, vendor provenance **2/2**, differential
  conformance **1531 passed / 0 failed / 0 flaky / 0 skipped** in about
  **14.3 minutes**; wire conformance, release docs, ESLint, build/types, size,
  DAG, dead-code, isolated pack, compat smoke and parity passed.
  Main-entry gzip remains **44998 / 9688 B**. Parity remains **1034 total /
  101 active / 933 mapped-pending**, coverage **0.0977**, dirty ledgers **0**,
  errors `[]`. Product/test fix commit: `0e26e49bbf046069b2866d2dd62c0fea214f6424`.

## 182. Round-174 empty-id presence checks and chooser restore boundary

- AGY round174 returned `CHANGES-NEEDED` against `6bc619d`, reporting three
  edge regressions around the new remounted-header identity logic. Main-session
  reruns of the unchanged probes reproduced `D1/D2a/D2b/D3`, `V1/V2`, `A2/A7`
  and the interacting `V3` behavior before any source edit.
- The valid public id `''` was incorrectly rejected by the new live-header
  lookup and by the older anchor-guard rebinding condition. Both now distinguish
  only `null`/`undefined` from a present string id. This restores own-button
  click suppression, Escape/Sort focus and scroll-guard rebinding for empty-id
  columns without changing API id allocation or coercion.
- `dismissPopup` also used `if (reopenId)`, so a context-menu-open empty-id
  column closed without reopening when its own header button was clicked. It
  now tests `reopenId !== undefined`; `undefined` still means no replacement
  menu. After the identity fix, this is also required for the same interaction
  after hide/show.
- The round173 live replacement focus fallback is menu-only. REF restores a
  connected chooser launcher normally, but after hide/show detaches that target
  it leaves focus on `BODY`; it does not apply the column menu's replacement
  header behavior to chooser close. Connected chooser restoration is unchanged.
- Corrected the round173 unit assumption that `''` meant a missing id, and added
  one empty-id anchor-guard test plus a **14-case dual-host** browser spec.
  Cases cover API/button own-button close, Escape/Sort focus and sort state,
  context-menu close/reopen events, and chooser handoff/direct close after
  remount. New browser cases passed **14/14**; core plus compat column-menu
  Vitest passed **87 files / 553 tests**, and complete Vitest **201 files /
  1720 tests**.
- All five unchanged AGY probe groups were rerun after rebuilding. E1–E6,
  A1–A5/A7/A8, D1/D2a/D2b/D4a/D4b/D5/D6/D7 and V1/V2/V4 matched; A6/D3/V3 had
  the same behavior except REF's `columnHeaderContextMenu` log. Keyboard
  title-level differences remained host decorations, the documented OG
  Home/End extension and REF's pre-debounce timing. Historical round161–173
  controls plus round52/53/60/61 empty-id cases passed **163/163**.
- Full lint and parity passed; parity remains **1034 total / 101 active / 933
  mapped-pending**, coverage **0.0977**, dirty ledgers **0**, errors `[]`.
- Full M7 passed with `ok: true`: coverage **99.2/97.23/98.85/99.2%**,
  main-entry gzip **44998/9688 B**, product browser **139/139**, vendor
  provenance **2/2**, and differential **1545/1545** with zero failures,
  flakes or skips in 14.5m. Product/test fix commit:
  `6229aec987c026070b46b94a45bb91a93ed44796`. No historical assertion, fixture,
  timeout or limit was relaxed.

## 183. Round-175 subtree-scoped searched-group override invalidation

- AGY round175 returned `CHANGES-NEEDED` against `11946de`, reporting that an
  unrelated leaf visibility change wiped every ordinary-chooser temporary
  group override. Unchanged `D1/D2/V2` reproduced G1 flipping from the transient
  checked state to unchecked after G2 changed, which inverted the next G1
  toggle. `V1` showed that hiding G2 also cleared Outer and Inner, while an
  Outer-only direct-child change incorrectly cleared Inner as well.
- Ordinary chooser sync now computes the symmetric hidden-set difference. A
  resolved-tree/key change still clears all overrides. For visibility-only
  updates, each group deletes its override only when at least one descendant
  leaf id intersects the changed set; nested ancestors are therefore cleared
  without clearing unaffected children. The existing `columnLayout`
  `refreshGroupLocks` path, Select All, expansion and explicit toggle behavior
  remain unchanged.
- Added **2 unit cases** and an **8-case dual-host** browser spec. The browser
  matrix covers unrelated leaf click, G2 group click, API hide/show/hide, the
  next G1 toggle and hidden state, plus nested Outer/Inner invalidation through
  G2 `d`, Outer direct child `c`, and Inner child `b`. The two unit cases failed
  before the fix; all **8/8** new browser cases passed afterward. Core plus
  compat column-menu Vitest passed **88 files / 555 tests**, and complete Vitest
  **202 files / 1722 tests**.
- After rebuilding, unchanged AGY `C1`–`C6`, `D1`, `D2`, `V1`, `V2`, `R5/R6/R8`,
  `K1/K3/K4/K5/K6`, `D5` and `V4` matched. `R4a/R4b` retained only REF's
  contextmenu event log and `V3` the escaped `col-id` attribute. `R7/D3` remain
  the stacked-popup `PC3`/`PC6` boundary, and `K2/D4` the REF click-open-submenu
  focus-loss quirk. The old `probe2` stops at its known R5 role-selector error;
  the separate unchanged `probe2b` completed R5 successfully.
- Historical round161–174 controls plus round52/53/60/61 empty-id and identity
  controls passed **177/177** in 1.5m.
- Full ESLint and parity passed; parity remains **1034 total / 101 active / 933
  mapped-pending**, coverage **0.0977**, dirty ledgers **0**, errors `[]`.
  Main-entry gzip remains **44998/9688 B**, and `chooser-tree-state.ts` is
- Full M7 passed with `ok: true`: coverage **99.2/97.23/98.85/99.2%**,
  product browser **139/139**, vendor provenance **2/2**, and differential
  **1553/1553** with zero failures, flakes or skips in 14.3m. Product/test fix
  commit: `8b0efd906712a250f4b29a6ac2d5357e76100eac`; docs commit is recorded
  in the round175 outcome report. No historical assertion, fixture, timeout or
  limit was relaxed.

## 184. Round-176 disabled-parent hover ownership inside an open submenu

- AGY round176 returned `CHANGES-NEEDED` against `2e8d7a84`, reporting that
  hovering a disabled parent item while focus was inside its open submenu tore
  down the child and redirected the next keyboard activation to the parent
  menu. Unchanged `probe5` reproduced REF retaining two menus and `ChildA`
  focus while OG returned to `Parent`; the following ArrowDown/Enter activated
  REF `ChildB` versus OG `BottomAct`. V2–V4 and later V5/V6 controls isolated
  the distinction to child-owned focus rather than disabled hover alone.
- Disabled-item pointer enter now has three distinct states. With no open child
  it only clears transient state; with parent-owned focus it uses the existing
  `closeSubmenu` path and restores parent focus; with child-owned focus it
  leaves the child open and untouched. The same containment predicate is used
  by root pointer leave and disabled hover, and lives in `submenu-focus.ts`.
  Enabled-item hover behavior is unchanged. `menu-popup.tsx` is **348 lines**.
- Added **3 unit cases** and an **8-case dual-host** browser spec covering
  ArrowRight, Enter and hover entry into the child, disabled hover, then
  ArrowDown/Enter activation of `ChildB`; the control keeps focus on `Parent`,
  closes the child and activates `BottomAct`. Before the final fix the new
  spec had exactly **3 failed / 5 passed**, and afterward **8/8** passed in
  13.5s. Round6 plus the new spec passed **12/12**. Complete Vitest passed
  **203 files / 1725 tests**.
- After rebuilding, unchanged AGY `probe5` V1–V4 and `probe5b` V5–V6 all
  matched; `probe4c` D1c–D7c all matched, including previously failing D2c.
  Other chooser, replacement/anchor and keyboard checks in round176 matched
  apart from the already-carried contextmenu log, selector and stacking
  boundaries.
- Full ESLint and parity passed; parity remains **1034 total / 101 active / 933
  mapped-pending**, coverage **0.0977**, dirty ledgers **0**, errors `[]`.
  Main-entry gzip remains **44998/9688 B**.
- Full M7 passed with `ok: true`: coverage **99.2/97.23/98.85/99.2%**,
  product browser **139/139**, vendor provenance **2/2**, and differential
  **1561/1561** with zero failures, flakes or skips in 14.3m. Product/test fix
  commit: `f99960e4f8beeb3ef4d9d97d3dccbb1f1c065c5a`; docs commit is recorded
  in the round176 outcome report. No historical assertion, fixture, timeout or
  limit was relaxed.

## 185. Round-177 separator-hover dismissal and the REF 80ms delay

- AGY round177 returned `CHANGES-NEEDED` against `d52bb276`, reporting that a
  separator has no pointer-enter dismissal path, so a parent-focused submenu
  remained mounted and clickable. Unchanged V1–V4 reproduced stale `Pin Left`,
  `ChildA` and `L2ItemA` actions in default, hover-open, click-open and
  three-level menus; V5/V6 child-focus controls matched. S1/S2 also showed a
  timing difference at 50ms after the first synchronous final-state fix.
- Separator pointer enter now cancels pending item-open work and uses the same
  ownership predicate as disabled-item hover. An open child is scheduled to
  close after **80ms** only when focus is not inside that child; the callback
  rechecks focus and then uses `closeSubmenu()` to restore the parent item.
  Entering another item clears the timer through the existing hover-timer
  path. Child-focused hover and enabled-item behavior remain unchanged.
  `menu-popup.tsx` is exactly **350 lines**.
- Added **3 unit cases** and a **10-case dual-host** browser spec for default,
  hover-open, click-open, child-focused and three-level separator behavior.
  The default-menu case also checks that both sides retain two menus at 30ms
  and collapse by 180ms. Before the fix the spec had **4 failed / 6 passed**;
  after the timing adjustment round176+177 controls passed **18/18** in 13.8s.
  Complete Vitest passed **204 files / 1728 tests**.
- Unchanged AGY probes after rebuilding: S1–S7, V1/V2/V3/V5/V6, N1–N9,
  CC1–CC6 and all listed P1/P2/P3a/P3b/P6–P9b cases matched. V4's stale click
  produced no action on either side but left one REF root menu versus zero OG
  menus. `elementFromPoint` and capture-path tracing showed that REF's old L2
  coordinates hit the retained L0 menu list while OG's hit a grid cell; this
  is popup placement/geometry and the ordinary outside-pointerdown boundary,
  not a distinct action-dispatch defect. Outside-close logic was unchanged.
- Full ESLint and parity passed; parity remains **1034 total / 101 active / 933
  mapped-pending**, coverage **0.0977**, dirty ledgers **0**, errors `[]`.
  Exact main-entry gzip remains **44998/9688 B**.
- Full M7 passed with `ok: true`: coverage **99.2/97.23/98.85/99.2%**,
  product browser **139/139**, vendor provenance **2/2**, and differential
  **1571/1571** with zero failures, flakes or skips in 14.4m; wire duration
  **864092ms**. Product/test fix commit:
  `b683f79293ad302ded4b2c1fa28c4d699556eaab`; docs commit is recorded in the
  round177 outcome report. No historical assertion, fixture, timeout or limit
  was relaxed.

## 186. Round-178 submenu hover grace transitions and ancestor-focus restoration

- AGY round178 returned `CHANGES-NEEDED` against `3e4726c2`, reporting that
  crossing an enabled sibling or brief outside gap destroyed an open child
  immediately, hovering ParentB left ParentA's stale child clickable for the
  full open delay, and a separator dismissal survived entry onto a disabled
  child. Unchanged V1–V6, D1/D2/D4/D5/D7 and H2/H3/H5/H5b/H9 reproduced the
  failures. REF uses an **80ms** grace dismissal and cancels it when the pointer
  enters the existing child layer, including a disabled child that cannot take
  DOM focus. ParentA closes at about 80ms while ParentB retains the original
  roughly 300ms total hover-open latency.
- Enabled transitions to a different item now defer focus/active transfer and
  child teardown for 80ms. A different submenu parent then schedules its open
  for another 220ms. Root pointer leave uses the same parent-owned delayed
  dismissal, and nested-layer `pointerover` cancels that timer. Re-entering the
  current parent and disabled-item ownership behavior remain distinct.
- The first complete M7 exposed an adjacent focus regression in the existing
  round119 three-level reopen test: L1 was focused on pointer return, then the
  departing L2 timer restored focus to L2 and the active element became BODY.
  `closeSubmenu` now restores parent focus only when focus is inside the closing
  layer or outside another ancestor menu; it does not steal focus from an
  already-focused ancestor item. The historical round119 test was not modified.
- Added **4 unit cases** and a **16-case dual-host** browser spec covering
  default Pin diagonal movement, custom ChildB paths with parent/child focus,
  outside-gap return, disabled-child entry, ParentA-to-ParentB timing and stale
  clicks, plus the settled sibling activation control. Round119 plus
  rounds176–178 passed **40/40**, and all column-menu Playwright specifications
  passed **1268/1268** in 12.9m. Complete Vitest passed
  **205 files / 1732 tests**.
- Unchanged AGY probes after rebuilding: V1–V8 and D1–D7 all matched; C1–C4 and
  T1–T2 matched; probe1 matched apart from the deliberately retained H6 REF
  keyboard quirk, where ArrowRight can be followed by the old separator timer
  tearing down the new child. Round177 V4 remains a geometry/outside-click
  difference with no stale action.
- Full ESLint and parity passed; parity remains **1034 total / 101 active / 933
  mapped-pending**, coverage **0.0977**, dirty ledgers **0**, errors `[]`.
  Exact main-entry gzip remains **44998/9688 B**.
- The first M7 run passed all stages through product browser and parity but its
  wire phase had **1586 passed / 1 failed** at round119. After the focus guard,
  final M7 passed with `ok: true`: coverage **99.2/97.23/98.85/99.2%**, product
  browser **139/139**, vendor provenance **2/2**, and differential
  **1587/1587** with zero failures, flakes or skips in 14.6m; wire duration
  **879055ms**. Product/test fix commit:
  `a4fb5c46aa21eec0939b457c97ada8537a59fe23`, pushed with matching local and
  remote hashes. Docs commit is recorded in the round178 outcome report. No
  historical assertion, fixture, timeout or limit was relaxed.

## 187. Round-179 deferred-click focus ownership and disabled activation

- AGY round179 returned `CHANGES-NEEDED` against `33a20c37`, reporting two
  Medium findings in clicks during the 80ms sibling-hover grace window.
  Unchanged probe4 reproduced B1–B6 and probe3 reproduced S1/S2: deferred
  `closeSubmenu` bounced DOM focus back to ParentA, native mousedown moved
  logical active to StickyAct/DisabledTop before the transition completed,
  ArrowDown cancelled the dismissal timer while retaining stale A1, and Enter
  could activate the wrong item. B7 was the settled-click control.
- The deferred timer now clears `openSub` without restoring focus to the old
  parent, then sets active to the hovered item. Ordinary siblings without a
  submenu prevent premature mousedown focus transfer through
  `shouldPreventDeferredItemFocus`; submenu parents keep immediate focus so
  ParentB's matched ArrowRight/Enter path is preserved. Disabled items no
  longer overwrite logical active on focus, and Enter/Space checks the actual
  event target's `aria-disabled` before activation.
- An attempted unconditional `setOpenSub(null)` in `focusAt` caused the
  existing round115 keyboard test to close the Pin child during Sort
  Ascending→Descending navigation (two menus expected, one observed). The
  historical conditional close was restored: closing is needed when navigating
  from the open parent or another submenu-bearing item, while ordinary
  navigation elsewhere can preserve the child. The deferred pointer/disabled
  guards prevent the stale-child state without changing that keyboard case.
- Added **2 unit cases** and a **16-case dual-host** browser spec for StickyAct
  clicks with parent/child focus, stale A1 clicks, child-focused ArrowDown and
  Enter, disabled-click navigation and activation, and ParentB keyboard entry.
  Round115 plus the new spec passed **18/18** in 20.8s; round116/117/119/120
  passed **27/27** in 32.0s. Complete Vitest passed
  **206 files / 1734 tests**. `menu-popup.tsx` is **349 lines** and
  `submenu-focus.ts` **32 lines**.
- After rebuilding, unchanged AGY probe4 B1–B7 all matched and probe1 P1–P9
  matched except known P10 `PC3`/`PC6` stacking. Probe3 S1/S2/C5/T1/T2/T5/T7
  matched, with only known T3 chooser-to-menu Escape restoration remaining.
  The first broad mousedown prevention had regressed P1/P2 and was narrowed
  before these final checks.
- Full ESLint and parity passed; parity remains **1034 total / 101 active / 933
  mapped-pending**, coverage **0.0977**, dirty ledgers **0**, errors `[]`.
  Exact main-entry gzip remains **44998/9688 B**.
- All column-menu Playwright specifications passed **1284/1284** in 12.9m.
  Final complete M7 passed with `ok: true`: coverage
  **99.2/97.23/98.85/99.2%**, product browser **139/139**, vendor provenance
  **2/2**, and differential **1603 passed / 0 failed / 0 flaky / 0 skipped**
  in 14.6m; wire duration **881038ms**. All build, coverage, lint, dependency,
  dead-code, isolated-pack, compat-dist and parity stages passed.
- Product/test commit:
  `decf5454e5e547bb475ea6ea01d201e41dd80015`, pushed normally with matching
  local and remote full hashes. No historical assertion, fixture, timeout or
  limit was relaxed.

## 188. Round-180 uninitialized hover-submenu active state

- AGY round180 returned `CHANGES-NEEDED` against `10758cc7`, reporting a
  disabled-click focus failure in hover-opened children and a Home/End
  difference. Unchanged probe4 reproduced D1b/D2/H1 and probe1 reproduced
  K1/K8. The disabled-child defect was confirmed and fixed; Home/End was not
  changed because rounds102, 158, 168 and 174 explicitly classify menu
  Home/End navigation as an intentional OG ARIA extension. The resulting
  action differences are not a new finding.
- A hover-opened child mounts with `focusOnMount=false`, leaving logical
  `active=-1` while the parent retains DOM focus. Clicking a disabled child
  after round179 no longer hijacked active, but also left the child
  uninitialized. ArrowDown from `-1` could select the disabled index, ArrowUp
  wrapped incorrectly, and Enter either stalled or activated the wrong item.
  `shouldInitializeActiveOnDisabledFocus` now initializes `active` to `first`
  only for `active < 0 && first >= 0`; the existing layout effect focuses the
  first enabled child. Settled layers and all-disabled layers are unchanged.
- Added **2 unit cases** and an **8-case dual-host** browser spec covering
  leading and middle disabled children, ArrowDown/ArrowUp/Enter sequences and
  the hover-only control. The new spec plus round179 passed **24/24** in
  19.4s; focused rounds178–180 unit tests passed **8/8**. Complete Vitest passed
  **207 files / 1736 tests**. `menu-popup.tsx` remains **349 lines** and
  `submenu-focus.ts` is **35 lines**.
- Unchanged probe4 D1a/D1b/D2/D3 all matched after rebuilding; probe1 K8,
  K5b, K6 and K7 matched. H1/K1 retain only the documented Home/End extension.
  K5a/K5c/K5d remain the sibling-hover counterpart of the deliberately
  unreproduced REF stale-timer quirk. K2/K4 are known disabled visual-focus
  differences, and K9 is same-tick hide/show replacement under a stationary
  pointer rather than a newly established action-dispatch defect.
- Full ESLint and parity passed; parity remains **1034 total / 101 active / 933
  mapped-pending**, coverage **0.0977**, dirty ledgers **0**, errors `[]`.
  Exact main-entry gzip remains **44998/9688 B**.
- All column-menu Playwright specifications passed **1292/1292** in 12.9m.
  Final complete M7 passed with `ok: true`: coverage
  **99.2/97.23/98.85/99.2%**, product browser **139/139**, vendor provenance
  **2/2**, and differential **1611 passed / 0 failed / 0 flaky / 0 skipped**
  in 14.6m; wire duration **876759ms**. All build, coverage, lint, dependency,
  dead-code, isolated-pack, compat-dist and parity stages passed.
- Product/test commit:
  `b9ffdda2263c4b7cbbb84806a247fbcd900d0e74`, pushed normally with matching
  local and remote full hashes. No historical assertion, fixture, timeout or
  limit was relaxed.

## 189. Round-181 nested-ancestor, deferred-teardown and disabled-click focus

- AGY round181 returned `CHANGES-NEEDED` against `84015cbd`, reporting three
  Medium focus-ownership defects. Unchanged probe4 reproduced V1a/V2a/V2b/
  V3a and probe1 reproduced KT2/KT4/KT5 before editing; V2c/V2d/V3b and
  KT1a/KT1b/KT3/KT6/KT7 served as controls. All three findings were confirmed
  independently and fixed. Home/End remained the documented intentional OG
  ARIA extension and was not refiled or removed.
- Re-hovering L0 while L2 is focused no longer steals focus to ParentA or
  remounts L1, so Enter activates the focused `AA1` in both keyboard- and
  hover-opened trees. The guard does not test mere grandchild existence:
  that broader first version incorrectly preserved descendants in round119/
  120, where REF collapses them after returning pointer focus to L1 without
  focus inside L2. `isFocusInGrandchildSubmenu` checks the actual active
  element inside the direct grandchild layer. Two-level L0 re-hover, L1
  re-hover while L2 exists, and keyboard-driven already-open ancestor reopen
  retain their historical remount and post-process behavior.
- The 80ms deferred sibling transition now explicitly focuses its target.
  This prevents BODY focus when old child unmount happens after `active` has
  already reached the target and React bails out of the layout effect. The
  callback still avoids `closeSubmenu()`'s old-parent focus restoration and
  retains the subsequent 220ms nested-parent opening delay.
- For a disabled item receiving focus from outside its current layer, an
  initialized layer with an enabled active item now returns DOM focus to that
  active item. Same-layer disabled clicks keep disabled focus and the
  Enter/Space target guard. Uninitialized hover children retain round180
  initialization; all-disabled layers and root-menu behavior are unchanged.
- Added **4 unit cases** and a **16-case dual-host** browser spec covering
  keyboard/hover L2 preservation, direct-child remount controls, deferred
  Escape and ArrowRight+Enter, outside-layer disabled restoration and the
  same-layer control. The new spec passed **16/16**; refined round119/120 plus
  new-spec controls passed **32/32**. Unchanged probe4 passed **7/7** and
  probe1 passed **8/8** after rebuilding. Complete Vitest passed
  **208 files / 1740 tests**. `menu-popup.tsx` is **350 lines**, exactly at the
  existing ceiling, and `submenu-focus.ts` is **43 lines**.
- Full ESLint and parity passed; parity remains **1034 total / 101 active /
  933 mapped-pending**, coverage **0.0977**, dirty ledgers **0**, errors `[]`.
  Exact main-entry gzip remains **44998/9688 B**, and `git diff --check`
  passed. All column-menu Playwright specifications passed **1308/1308** in
  **13.0m**.
- Final complete M7 passed with `ok: true`: coverage
  **99.2/97.23/98.85/99.2%**, product browser **139/139** in **27.5s**, vendor
  provenance **2/2**, and differential **1627 passed / 0 failed / 0 flaky /
  0 skipped** in **14.7m**; wire duration **885199ms**. All build, coverage,
  lint, dependency, dead-code, isolated-pack, compat-dist and parity stages
  passed.
- Product/test commit:
  `d02675eb6b1293dd4cbcc1d9eade279cf8ef127c`, pushed normally with matching
  local and remote full hashes. No historical assertion, fixture, timeout or
  limit was relaxed.

## 190. Round-182 ancestor-layer disabled focus and separator blur

- AGY round182 returned `CHANGES-NEEDED` against `cf5b93aa`, reporting an
  ancestor-layer disabled-click focus failure and an ArrowUp wrap error from
  `active=-1`. Unchanged probe4 reproduced V1a/V1b/V2/V3 and V5a; probe1
  reproduced T1/T2/T8 before editing. V4 was the same-layer control. V5b/V5c
  and main-session pointer-focused variants additionally established the
  separator-click focus/close distinction and were fixed in the same path.
  T3/T10 on the AGY `c1` fixture had overlapping popups and were not separate
  findings. Home/End remained the intentional OG ARIA extension.
- Focus containment now compares the target's closest `.og-column-menu` with
  the actual layer via `isFocusInSameLayer`; `root.contains` was incorrect
  for OG because descendant layers are nested in their parent's DOM subtree.
  A disabled option receiving focus from a descendant clears its layer's
  direct `openSub`, and an initialized layer with an enabled active item
  restores focus to that item. Same-layer disabled clicks retain disabled
  focus and the Enter/Space target guard. Uninitialized hover layers and
  all-disabled layers are unchanged.
- ArrowUp from `active<0` now selects the last focusable item rather than
  computing `active-1`, which skipped the final item. Separator mousedown
  prevents native focus, clears the descendant subtree when previous focus
  belongs to a descendant, closes a depth>0 layer when focus came from
  outside that layer, and blurs the active element. Same-layer separator
  clicks keep the current layer mounted; ancestor clicks collapse the
  relevant descendants. Root `tabIndex={-1}` remains necessary for initial
  and all-disabled behavior and was not removed.
- REF leaves stale `aria-expanded="true"` after the descendant-to-ancestor
  disabled dismissal even though its descendant menus are unmounted. OG
  keeps the normal `false`; the new browser spec records this narrow stale
  attribute difference while matching menus, focus, Enter and reopen actions.
- Added **2 unit cases** and an **18-case dual-host** browser spec covering
  L1→L0, L2→L1 and L2→L0 disabled clicks, same-layer control, hover-opened
  and focused-child separator behavior, root separator with and without a
  child, and subsequent keyboard actions. The L2→L0 test scrolls the root
  target into view and verifies its actual pointer hit instead of clicking
  clipped or overlapping coordinates. New spec passed **18/18**; historical
  rounds115/116/117/119/120 and 176–181 plus the new spec passed **121/121**.
  Complete Vitest passed **209 files / 1742 tests**. `menu-popup.tsx` remains
  **350 lines**; `submenu-focus.ts` is **51 lines**.
- Unchanged probe4 V5a/V5b/V5c and V6 now match, with V4 still matching;
  V1a/V1b/V2/V3 differ only in the stale REF `aria-expanded` value described
  above. Unchanged probe1 T8 matches and T1/T2 have only that same attribute
  difference. No AGY probe was edited.
- Full ESLint and parity passed; parity remains **1034 total / 101 active /
  933 mapped-pending**, coverage **0.0977**, dirty ledgers **0**, errors `[]`.
  Exact main-entry gzip remains **44998/9688 B**, and `git diff --check`
  passed. All column-menu Playwright specifications passed **1326/1326** in
  **13.1m**.
- Final complete M7 passed with `ok:true`: coverage
  **99.2/97.23/98.85/99.2%**, product browser **139/139** in **28.8s**, vendor
  provenance **2/2**, and differential **1645 passed / 0 failed / 0 flaky /
  0 skipped** in **15.1m**; wire duration **911266ms**. All build, coverage,
  lint, dependency, dead-code, isolated-pack, compat-dist and parity stages
  passed.
- Product/test commit:
  `83776812cb0b33bd6af7e06b4eec5c0195132c24`, pushed normally with matching
  local and remote full hashes. No historical assertion, fixture, timeout or
  limit was relaxed.

## 191. Round-183 separator clicks cancel descendant hover dismissal

- AGY round183 returned `CHANGES-NEEDED` against `0187c037`, reporting that a
  separator click in a layer with a hover-opened child left the child mounted
  during the 80ms grace period. The surviving parent-owned hover timer then
  called `closeSubmenu()` and restored focus from BODY to ParentA/SubA, so
  Enter and ArrowDown+Enter could reopen the child or activate an item.
  Unchanged probe4 reproduced V1a/V1b/V1c and probe1 reproduced K2 before the
  edit. V1d confirmed that separator hover without click must retain delayed
  dismissal and parent-focus restoration.
- Separator `mousedown` now clears `hoverTimer.current` and closes the layer's
  direct `openSub` whenever that layer itself remains mounted, including
  focus already in the same layer or on BODY. The round182 descendant-focus
  and depth>0 outside-focus branches are unchanged, followed by the explicit
  active-element blur. Real clicks therefore dismiss descendants immediately
  and leave BODY focus, while hover-only behavior remains as before.
- The chooser V2b/C6 difference was reviewed with AGY probe2/probe4/probe5:
  `defaultColDef` resync changes a locked-only search group's transient
  `aria-checked` override in REF but not OG, with identical real column
  visibility. It remains within the accepted locked-only search boundary and
  was not changed.
- Added an **8-case dual-host** browser spec covering root and L1 separator
  clicks with hover-open descendants, root separator after a BODY-focused
  child separator, post-timer keyboard inactivity, and the hover-only
  control. Pointer targets are scrolled into view and verified with
  `elementFromPoint().closest(...)` before real mouse clicks. New spec passed
  **8/8**; rounds115/116/117/119/120 and 176–182 plus the new spec passed
  **129/129**. Focused round178–182 Vitest passed **5 files / 14 tests**.
  `menu-popup.tsx` remains **350 lines**.
- After rebuilding, unchanged probe4 V1a/V1b match completely; V1c differs
  only in REF's stale `aria-expanded="true"` after descendant dismissal,
  with matching menus, BODY focus, mounts, actions and subsequent keys.
  V1d/V2a remain MATCH. Unchanged probe1 K2 now matches; K10 has only that
  stale-expanded difference. K8 retains the known PC3/PC6 stacked-popup
  boundary. No AGY probe was edited.
- Full ESLint and parity passed; parity remains **1034 total / 101 active /
  933 mapped-pending**, coverage **0.0977**, dirty ledgers **0**, errors `[]`.
  Exact main-entry gzip remains **44998/9688 B**, and `git diff --check`
  passed. All column-menu Playwright specifications passed **1334/1334** in
  **13.3m**.
- Final complete M7 passed with `ok:true`: coverage
  **99.2/97.23/98.85/99.2%**, product browser **139/139** in **29.5s**, vendor
  provenance **2/2**, and differential **1653 passed / 0 failed / 0 flaky /
  0 skipped** in **15.2m**; wire duration **914111ms**. All build, coverage,
  lint, dependency, dead-code, isolated-pack, compat-dist and parity stages
  passed. Complete Vitest remained **209 files / 1742 tests** because this
  round added browser coverage only.
- Product/test commit:
  `bbff8e52f5e4459032860dcf35b40a375b4bf4d0`. No historical assertion,
  fixture, timeout or limit was relaxed.

## 192. Round-184 disabled clicks cancel descendant hover timers

- AGY round184 returned `CHANGES-NEEDED` against `422548b`, reporting the
  disabled-item counterpart of the round183 separator timer defect.
  Unchanged probe4 reproduced V1a/V1b/V1c and probe1 reproduced D1/D2/D3:
  clicking DisRoot/DisL1 left the hover-open child mounted, then the surviving
  80ms timer moved focus back to ParentA/SubA and allowed Enter to reopen the
  child or activate its actions. V1d/D10 confirmed that hover without click
  must still use delayed dismissal and ParentA focus restoration.
- Disabled item `onMouseDown` now clears `hoverTimer.current` and the layer's
  direct `openSub`; it does not prevent native focus. Existing `onFocus`
  rules therefore retain DisRoot/DisL1 for same-layer clicks and restore the
  ancestor item for descendant/BODY-originated focus. Enabled-item deferred
  focus prevention is unchanged. `menu-popup.tsx` remains **350 lines**.
- CH3/V2a/V2c were checked as the carried `columnLayout` detached old-column
  mutation boundary: REF's detached old column and re-added live column can
  hold different checkbox/visibility state. V2b group reveal matched; no new
  chooser behavior was changed.
- Added an **8-case dual-host** browser spec covering root and L1 disabled
  clicks with hover-open descendants, a BODY-focused child separator followed
  by ancestor disabled click, post-timer keyboard behavior, and the hover-only
  control. Every item click verifies its actual `elementFromPoint` target.
  New spec passed **8/8**; rounds115/116/117/119/120 and 176–183 plus the new
  spec passed **137/137**. Focused round178–182 Vitest passed **5 files /
  14 tests**.
- After rebuilding, unchanged probe4 V1a–c and probe1 D1–D3 match in menu
  count, DOM focus, mounts, actions and subsequent keys. Their only remaining
  difference is REF's stale `aria-expanded="true"` after disabled dismissal;
  OG reports `false`. The new spec records that side-specific attribute while
  asserting matching interactive behavior. V1d/D10 and D4–D8 remain MATCH;
  D9 retains the known REF transient stacked submenu and stale hover-remount
  timer with matching settled Enter behavior. No AGY probe was edited.
- Full ESLint and parity passed; parity remains **1034 total / 101 active /
  933 mapped-pending**, coverage **0.0977**, dirty ledgers **0**, errors `[]`.
  Exact main-entry gzip remains **44998/9688 B**, and `git diff --check`
  passed. All column-menu Playwright specifications passed **1342/1342** in
  **13.4m**.
- Final complete M7 passed with `ok:true`: coverage
  **99.2/97.23/98.85/99.2%**, product browser **139/139** in **31.1s**, vendor
  provenance **2/2**, and differential **1661 passed / 0 failed / 0 flaky /
  0 skipped** in **15.2m**; wire duration **913701ms**. All build, coverage,
  lint, dependency, dead-code, isolated-pack, compat-dist and parity stages
  passed. Complete Vitest remained **209 files / 1742 tests** because this
  round added browser coverage only.
- Product/test commit:
  `ff469aa882d439099b291723aa2024d278d9c6b4`. No historical assertion,
  fixture, timeout or limit was relaxed.

## 193. Round-185 action-plus-submenu clicks retain deferred focus

- AGY round185 returned `CHANGES-NEEDED` against `95bb610`, reporting that
  an item defining both `action` and `subMenu` took native mousedown focus
  during an open sibling's 80ms deferred hover transition. Unchanged probe4
  reproduced V1a/V1b/V1c and probe5 V1e in two and three levels: the click
  invoked the item's action but moved focus from A1/AA1 or ParentA to the
  clicked ParentAct/SubAct. Pointer leave then dismissed the original child
  and restored its parent, while immediate Enter could activate ParentAct a
  second time instead of A1.
- Enabled-item `onMouseDown` now uses the same click-opens-submenu predicate
  as `activate()`: deferred focus prevention applies only when
  `item.custom?.action === undefined && item.subMenu !== undefined`.
  Pure submenu parents retain immediate focus; ordinary action items,
  including sticky items with an unused `subMenu`, retain the prior deferred
  behavior. Disabled pointer handling and all hover/keyboard timers are
  unchanged. `menu-popup.tsx` remains **350 lines**.
- Added an **8-case dual-host** browser spec for L1 and L2 focused children,
  pointer leave after click, immediate Enter, hover-open parent focus and
  single activation of the original child item. Each click verifies its real
  `elementFromPoint` target 20ms after pointer entry. Before the edit the
  spec was **4 failed / 4 passed**, with every reference case passing and
  every OpenGrid case failing at the reported focus/action assertion; after
  the edit it passed **8/8**.
- Historical rounds115/116/117/119/120 and 176–184 plus the new spec passed
  **145/145** in **1.3m**. Focused round178–182 Vitest passed **5 files /
  14 tests**; focused ESLint and `git diff --check` passed. All column-menu
  Playwright specifications passed **1350/1350** in **13.7m**.
- After rebuilding, unchanged probe4 V1a/V1b/V1c and probe5 V1e are MATCH;
  probe4 V2a/V2b real-Tab chooser controls remain MATCH. V1d retains the
  known REF transient third menu and stale hover remount, with matching
  settled ParentB/B1 focus and Enter behavior. C5 was a synthetic-focus
  probe artifact, not a product difference. No AGY probe was edited.
- Full ESLint and parity passed; parity remains **1034 total / 101 active /
  933 mapped-pending**, coverage **0.0977**, dirty ledgers **0**, errors `[]`.
  Exact main-entry gzip remains **44998/9688 B**, and `git diff --check`
  passed. All column-menu Playwright specifications passed **1350/1350** in
  **13.7m**.
- Final complete M7 passed with `ok:true`: coverage
  **99.2/97.23/98.85/99.2%**, product browser **139/139** in **32.4s**, vendor
  provenance **2/2**, and differential **1669 passed / 0 failed / 0 flaky /
  0 skipped** in **15.4m**; wire duration **932851ms**. All build, coverage,
  lint, dependency, dead-code, isolated-pack, compat-dist and parity stages
  passed. Complete Vitest remained **209 files / 1742 tests** because this
  round added browser coverage only.
- Product/test commit:
  `b15323c571b15bd9c5dfdabe87507fa634bc680c`. No historical assertion,
  fixture, timeout or limit was relaxed.

## 194. Round-186 disabled-layer navigation and unchanged-index arrows

- AGY round186 returned `CHANGES-NEEDED` against `da718a0`, reporting two
  related keyboard defects. Unchanged probes reproduced that
  `if (first < 0) return` trapped focus in all-disabled root and L1 layers:
  later disabled items and their enabled submenus were unreachable by
  ArrowUp/Down. Separately, in a single-option layer, ArrowDown/Up computed
  `next === active` but still cleared hover timers and closed `openSub`,
  cancelling a pending 300ms open or unmounting an existing child.
- Mount-focused layers now initialize `active` to `first`, including `-1`
  for all-disabled lists. The `active < 0` layout-effect branch supplies
  initial DOM focus only for the root layer, retaining the first disabled
  item's DOM focus and round117's first-ArrowDown behavior without visual
  active state. Pointer-opened child layers do not run that root fallback.
  `focusAt` handles an empty focusable list, computes `next` first, and
  returns when `next === active` before clearing timers or changing
  `openSub`. Actual index changes retain the historical conditional close;
  round115 and the two-option E2 control still close on real navigation.
- An initial version added `focusOnMount` to the layout-effect dependencies
  and caused two round181 hover-remount failures by refocusing a child when
  its keyboard-open mode changed to pointer. The final root-only fallback
  with the original dependencies passed those controls unchanged.
  `menu-popup.tsx` remains **350 lines**.
- Added a **12-case dual-host** spec covering six scenarios: initial
  all-disabled root state and immediate ArrowRight; ArrowUp to DisSub then
  ArrowRight/Enter on A1; two ArrowDown commands to DisSub; real pointer
  down on disabled L1 Dis1 followed by ArrowDown/ArrowRight/Enter on AA1;
  single-option root/L1 ArrowDown/Up with real A1 activation; pending hover
  open preservation; and the multi-option close control. Before the edit
  it was **5 failed / 7 passed**, with all six reference scenarios passing
  and five OpenGrid scenarios failing; after the final edit **12/12**.
- Round181 plus the new spec passed **28/28**; rounds115/116/117/119/120 and
  176–186 passed **157/157**. Focused submenu Vitest passed **7 files /
  20 tests**, focused ESLint and `git diff --check` passed. Unchanged
  probe3/4/5/6 finished **24/24 MATCH**, including V_K7a–c, T1–T6, D1–D4,
  E1–E3 and R1/C1–C5. No AGY probe was edited.
- All column-menu Playwright specifications passed **1362/1362** in
  **13.5m**. Main-entry gzip remains **44998/9688 B**. Parity remains
  **1034 total / 101 active / 933 mapped-pending**, coverage **0.0977**,
  dirty ledgers **0**, errors `[]`.
- Final complete M7 passed with `ok:true`: coverage
  **99.2/97.23/98.85/99.2%**, complete Vitest **209 files / 1742 tests**,
  product browser **139 passed in 28.3s**, vendor provenance **2/2**, and
  differential **1681 passed / 0 failed / 0 flaky / 0 skipped** in
  **15.1m**; wire duration **910371ms**. All build, coverage, lint,
  dependency, dead-code, isolated-pack, compat-dist-smoke and parity stages
  passed. No historical assertion, fixture, timeout or limit was relaxed.
- Product/test commit:
  `9712b7c9ec2c21407bd4d723cbd4e532d1e4f62a`, pushed normally with local and
  remote full hashes matched.

## 195. Round-187 independent review PASS

- AGY round187 returned `PASS` against `4b0403a`; it found no confirmed product
  defect in the new keyboard/disabled/timer, chooser compound-invalidation and
  replacement/teardown sequences. Five focused Vitest files passed **14/14**.
- The main session sequentially reran all seven unchanged AGY probes.
  K1/K2a/K2b/K3/K5/K7/K8/K9, C2/C3/C4/C5, R1/R2/R4/R5, E1/E2/E3/E4/E6/E7,
  V2/V4 and P2/P3/P5/P6/P7 matched. V1/V3/V5/V6 differed only in REF clearing
  the visual active highlight while focus, submenu and final actions matched.
  K4 stale `aria-expanded`, K6 REF's uncancelled 80ms hover timer, C1 detached
  `columnLayout` mutation, R3 Escape focus restoration and R6 REF stacked
  popup remain carried residuals. R7 was the REF header drag/reorder artifact;
  P1 is OG's intentional empty-menu container focus.
- P4's two ArrowDown presses without an inter-key wait exposed REF timing;
  probe7's 60ms-separated sequence matched through Space and real visibility.
  No new live toggle-effect or action mismatch was established.
- No product source, test, fixture, timeout or limit changed in round187, so
  the round186 verification baseline remains current: **1362/1362**
  column-menu specs, **209 files / 1742 tests**, **1681/1681** differential
  cases, full M7 `ok:true`, gzip **44998/9688 B** and parity coverage
  **0.0977** with zero dirty ledgers. The complete M7 gate was not rerun for
  this review-only round.

## 196. Round-188 independent review PASS

- AGY round188 returned `PASS` against `766251e`, reporting **34/34** clean
  differential scenario matches across keyboard/timer, chooser and
  replacement/teardown groups. Focused Vitest passed **7 files / 20 tests**.
- The main session reran all six unchanged probes. KT1–KT9, CH1–CH4/CH7,
  RT1–RT7, H1–H3, E1/E2/E4/E5/E7/E8 and F2–F6 matched. CH5 again failed only
  because its REF expand-icon selector did not collapse G1 while OG did; the
  clean H3 keyboard-driven version matched through definition replacement,
  search clearing and the next real group toggle.
- H4 stopped the original probe4 script with a Playwright function
  serialization error before executing its case. This was a probe setup
  failure, not a product difference; E1 in probe5 covered the same deep-focus
  click/navigation hypothesis and matched.
- No product source, test, fixture, timeout or limit changed in round188, so
  the round186 full-gate baseline remains current: **1362/1362** column-menu
  specs, **209 files / 1742 tests**, **1681/1681** differential cases, M7
  `ok:true`, gzip **44998/9688 B**, parity coverage **0.0977** and zero dirty
  ledgers. The complete M7 gate was not rerun for this review-only round.

## 197. Round-189 independent review PASS

- AGY round189 returned `PASS` against `da858c6`, with **39/39** clean
  differential scenario matches across keyboard/Tab/disabled/timer, chooser
  compound state and replacement/teardown sequences. Focused Vitest passed
  **7 files / 20 tests**.
- The main session reran all five unchanged probes. All P2 and P5 cases
  matched, as did the valid P1/P3/P4 cases. P1_2/P1_7b differed only in OG's
  restored header text including the menu-button glyph; focus target, layers
  and actions matched.
- P3_4 and P3_7 reproduced the carried chooser-to-menu Escape-focus and REF
  stacked-popup boundaries. P3_3/P3_9's target interactions were superseded by
  clean P4_1/P4_2 controls. P4_4 opened no menu in either host; the remaining
  REF header-to-gridcell ArrowDown fallthrough is outside column-menu open and
  close behavior.
- No product source, test, fixture, timeout or limit changed in round189, so
  the round186 full-gate baseline remains current: **1362/1362** column-menu
  specs, **209 files / 1742 tests**, **1681/1681** differential cases, M7
  `ok:true`, gzip **44998/9688 B**, parity coverage **0.0977** and zero dirty
  ledgers. The complete M7 gate was not rerun for this review-only round.

## 198. Round-190 independent review PASS

- AGY round190 returned `PASS` against `b34cb22`, with **41/41** clean
  behavioral matches across 42 differential scenarios covering keyboard and
  timer ownership, chooser keyboard/compound invalidation, replacement and
  teardown. Focused Vitest passed **7 files / 20 tests**.
- The main session reran all five unchanged probes. K1–K10, C1–C7,
  R1/R2/R5–R8, P4_1–P4_8 and P5_1–P5_8 matched. C8 reproduced the carried
  suppressed-chooser initial-focus boundary; its subsequent key sequence
  starts from different focus positions and establishes no independent new
  toggle or action defect.
- R3/R4 matched on menu/dialog counts, BODY focus, order, actions, events and
  errors. The raw JSON differences were solely the probe reading
  `document.body.textContent` for BODY focus, including REF's inline setup
  script; this was serialization noise rather than behavior.
- No product source, test, fixture, timeout or limit changed in round190, so
  the round186 full-gate baseline remains current: **1362/1362** column-menu
  specs, **209 files / 1742 tests**, **1681/1681** differential cases, M7
  `ok:true`, gzip **44998/9688 B**, parity coverage **0.0977** and zero dirty
  ledgers. The complete M7 gate was not rerun for this review-only round.

## 199. Round-191 open-parent hover grace fix

- AGY round191 returned `CHANGES-NEEDED`: re-hovering an already-open parent
  immediately moved DOM focus from its focused direct child to the parent,
  whereas REF preserved child ownership for an 80ms grace interval. Early
  ArrowDown/Enter/Space/ArrowLeft therefore executed in the wrong layer.
- The main session reproduced V1–V5/V7 with the unchanged probes; V6's 130ms
  control matched. R4 remained the carried chooser-to-menu Escape-focus
  boundary, R5/R8 the stacked-popup/retained-dialog boundary, and K7's
  leave-to-BODY observation a REF focus-loss quirk. Chooser C1–C8 matched.
- `shouldDeferOpenParentHover` now extends the existing deferred-hover path to
  an enabled open parent when focus is inside its direct submenu. At 80ms OG
  transfers focus/active state without clearing `openSub`; the existing 220ms
  follow-up preserves descendant collapse and remount behavior.
- A new **10-case dual-host** spec covers direct-child ArrowDown/Enter/
  ArrowLeft, keyboard-opened third-layer ArrowDown/Enter and the post-grace
  control. Four stable defect scenarios were RED on OG and green on REF before
  the edit; an unstable extra hover-only standard-fixture case was removed,
  while AGY's original c0-fixture V7 remained the independent three-level
  hover evidence. One focused unit test was added.
- Verification after the fix: new spec **10/10**, original V1–V7 **all MATCH**,
  focused Vitest **7 files / 21 tests**, historical rounds115–120 and 176–186
  controls **167/167**, and all column-menu specs **1372/1372**. Complete M7
  passed `ok:true`; complete Vitest **209 files / 1743 tests**, coverage
  **99.2/97.23/98.85/99.2%**, product browser **139/139**, differential
  **1691/1691** with zero failed/flaky/skipped in **15.2m**, and wire duration
  **915088ms**. Gzip remains **44998/9688 B**; parity remains
  **1034 total / 101 active / 933 mapped-pending**, coverage **0.0977**, zero
  dirty ledgers and errors `[]`.
- Product/test commit:
  `8de0f55128e797d093d52f0db70c8344f939f3e3`, pushed normally with local and
  remote full hashes matched. The simple two-level K7 timeline can still show
  an additional OG submenu notification/remount count without a distinct final
  action mismatch; it remains bounded evidence for later review, not a reason
  to alter the verified focus path.

## 200. Round-192 deep-ancestor hover ownership fix

- AGY round192 returned `CHANGES-NEEDED`: the round181 direct-grandchild early
  return prevented an uncovered open ancestor from regaining focus when focus
  was in L2 or deeper. Subsequent keys therefore activated a stale deep item
  instead of the hovered ancestor. The main session reproduced V1–V5 with the
  unchanged probes; V6's 20ms control matched. K1–K10, C1–C7 and the valid
  replacement/deep-edge cases otherwise matched.
- Probe7 established that round181's standard `name`-fixture ParentA center is
  physically covered by REF's AA1 item. The old REF "preserve AA1" assertion
  therefore recorded a missed ParentA pointerenter, not an ancestor-focus
  rule. On ParentA's verified uncovered right edge, REF transferred focus by
  120ms, collapsed L2 by 400ms and activated BottomAct after ArrowDown/Enter.
- Removed the grandchild-only early return and its unused helper. The round191
  `shouldDeferOpenParentHover` path already tests focus anywhere in the direct
  child subtree, so the same 80ms grace and 220ms descendant-collapse sequence
  now applies at every depth. The two round181 tests use a hit-checked
  uncovered right edge and assert the REF transfer/collapse/action behavior;
  their unit coverage now targets `isFocusInSubmenu` without dropping query or
  containment assertions.
- New c0-fixture spec has **12 dual-host cases** covering three/four levels,
  keyboard and pointer opening, post-grace transfer, collapse-then-Enter and
  the 20ms control. Before the edit all six REF cases passed, five OG defect
  cases were RED and the grace control passed on both sides. After the edit
  the new spec passed **12/12**, focused Vitest **7 files / 21 tests**,
  historical rounds115–120 and 176–186 plus 191–192 controls **179/179**.
- All `column-menu-*.spec.ts` passed **1372/1372** and the base spec **12/12**.
  Complete M7 passed `ok:true`; complete Vitest **209 files / 1743 tests**,
  coverage **99.2/97.23/98.85/99.2%**, product browser **139/139**, differential
  **1703/1703** with zero failed/flaky/skipped in **15.3m**, and wire duration
  **922525ms**. Gzip remains **44998/9688 B**; parity remains
  **1034 total / 101 active / 933 mapped-pending**, coverage **0.0977**, zero
  dirty ledgers and errors `[]`.
- Product/test commit:
  `91d43b548cb8d0eef6e2e0de05e45499913c7493`, pushed normally with local and
  remote full hashes matched. At probe8's exact 380ms snapshot REF may retain
  a deeper layer longer while OG has already unmounted it; V2–V4 still match
  focus, intended action and final ownership. This transient layer-count
  difference has no distinct final-action consequence and is not copied.

## 201. Round-193 action focus survives popup close

- AGY round193 returned `CHANGES-NEEDED`: a root or submenu custom action that
  explicitly focused an external input/button or another column header had its
  focus stolen by the closing menu layer. Typing then went to the launching
  header, and a following Enter could sort `c0` instead of activating the
  external button. Main-session unchanged probe4 reproduced V1–V5; BlurOnly,
  NormalAct and own-button toggle-close controls matched and still required
  launcher restoration. Probe3's R3 uses mapped-pending `setFocusedCell` and is
  outside active M7 parity.
- `OgPopupLayer` now restores the menu launcher only when the gesture close
  leaves focus on BODY (`gestureClose && focusFellToBody`), matching the
  existing chooser guard. An `action()` that synchronously moves focus keeps
  that target; ordinary activation, explicit blur and own-button close still
  restore the original or live-rebound header. `popup-layer.tsx` remains 110
  lines and the change is in the independent menu chunk.
- The new dual-host spec has **16 cases**: five focus-transfer paths plus
  blur-only, ordinary-action and own-button controls. Before the edit all REF
  cases and the three OG controls passed, while the five OG transfer cases
  failed (**5 failed / 11 passed**); after the edit it passed **16/16** and
  original probe4 **V1–V8 all MATCH**. Focused Vitest passed **7 files /
  21 tests**, historical controls **191/191**, wildcard column-menu specs
  **1388/1388** plus base **12/12**, total **1400/1400**.
- Complete M7 passed `ok:true`; complete Vitest **209 files / 1743 tests**,
  coverage **99.2/97.23/98.85/99.2%**, product browser **139/139** in 30.7s,
  vendor provenance **2/2**, differential **1719/1719** with zero
  failed/flaky/skipped in **16.2m**, and wire duration **972168ms**. Gzip
  remains **44998/9688 B**; parity remains **1034 total / 101 active /
  933 mapped-pending**, coverage **0.0977**, zero dirty ledgers and errors `[]`.
- Product/test commit:
  `2d0790aec5b78dc1ef7d8afba2becee699085439`, pushed normally with local and
  remote full hashes matched. Round193 K1/K2/K7 retain only the known
  visual-active highlight difference, and C3/C5/C6 only the Collapse All
  `DIV`-versus-`BUTTON` tag difference; logical focus, tree state, visibility
  and actions match. Do not refile those details or mapped-pending
  `setFocusedCell` without a new observable consequence.

## 202. Round-194 review PASS

- AGY round194 returned `PASS`; no new confirmed product defect or source change
  resulted. Main-session sequential recheck of all six unchanged probes agreed
  with the report, and focused Vitest passed **7 files / 21 tests**.
- Keyboard, chooser, replacement and built-in action matrices matched except
  bounded known details. R194_K6 / K6a / K6c / K6e reproduce REF's uncancelled
  80ms dismiss timer: both sides initially focus A1, then REF can lose focus to
  BODY when the stale timer fires while OG clears it. K6b differs only in the
  visual-active highlight; K6d matches exactly.
- R194_C7 keeps identical real visibility after A1 and G1 clicks and differs
  only in the carried round172 D3 unlocked-to-locked uncontrolled-checkbox
  visual flip. Probe3 R4 stops on the REF `.ag-dialog-button` selector timeout;
  probe5 covers R4–R8 and all five pass. Probe6 E1–E8 all match, including
  built-in pin/reset/move focus restoration and chooser keyboard/search paths.
- Product/test baseline remains `2d0790aec5b78dc1ef7d8afba2becee699085439`;
  no full gate was rerun because no product files changed. The latest complete
  M7 remains `ok:true` with differential **1719/1719**, complete Vitest
  **209 files / 1743 tests**, column-menu specs **1400/1400**, gzip
  **44998/9688 B**, parity **1034 total / 101 active / 933 mapped-pending**,
  coverage **0.0977**, zero dirty ledgers and errors `[]`.

## 203. Round-195 review PASS

- AGY round195 returned `PASS`; no new confirmed product defect or source change
  resulted. Main-session sequential recheck of all four unchanged probes agreed
  with the report, and focused Vitest passed **7 files / 21 tests**.
- Chooser invalidation C1–C8 and deep-edge cases E1–E7 all matched. Keyboard
  K1–K7, K9 and K10 matched. K8 differs only at the intermediate 180ms snapshot:
  REF can retain an already-open child because its earlier hover timer was not
  cancelled, while OG collapsed it; both then settled to the same ParentA state,
  and ArrowRight/Enter produced one `A1` action and restored `HDR:c0`. This is
  the carried stale-timer/transient-layer boundary, not a reason to restore the
  REF timer.
- Replacement R2–R6 and R8 matched. R1's direct `showColumnChooser()` handoff
  restores the original `HDR:c0` on chooser Escape in OG, whereas REF falls back
  to BODY after its transient menuitem detaches; the following Enter therefore
  sorts only in OG. This remains the intentional §13/§111 menu-to-chooser policy
  of retaining the prior launcher target. Open/focus/action/event behavior
  matched. R7 matches final focus and c1 sorting, with only the carried stacked
  c0 popup and contextmenu event-log differences.
- Product/test baseline remains `2d0790aec5b78dc1ef7d8afba2becee699085439`;
  no full gate was rerun because no product files changed. The latest complete
  M7 remains `ok:true` with differential **1719/1719**, complete Vitest
  **209 files / 1743 tests**, column-menu specs **1400/1400**, gzip
  **44998/9688 B**, parity **1034 total / 101 active / 933 mapped-pending**,
  coverage **0.0977**, zero dirty ledgers and errors `[]`.

## 204. Round-196 separator-only root no-op and button focus

- AGY round196 found that root custom item arrays containing only
  `'separator'` opened a spurious empty OG popup, emitted visible and
  `postProcessPopup`, stole focus and could replace another column's open menu.
  REF 37.0.0 treats those root lists like `[]`: no popup or callback events,
  and no replacement of an existing menu. `buildMenuRequest` now applies the
  no-op guard to empty and pure-separator raw lists for both
  `getColumnMenuItems` and `colDef.columnMenuItems`.
- This refines the old §6/§11 wording that grouped unknown tokens and
  separators together. The accurate v37 distinction is: **unknown-token-only
  or separator-plus-unknown-token lists still open the zero-option surface**,
  while **pure-separator root lists are silent no-ops**. Separator-only
  `subMenu` arrays still open their nested surface; `['separator', 'pinLeft',
  'separator']` still renders its real token. Those controls are covered by
  the new regression.
- A real menu-button click whose open becomes a no-op also exposed a focus
  difference: OG left focus on BODY and Enter no longer sorted. The opener now
  restores the header when the button anchor differs from the header restore
  target. API and contextmenu paths have identical anchor/restore targets and
  receive no extra focus call. Explicit `[]` from the button uses the same
  corrected path.
- Legacy `mainMenuItems` and `getMainMenuItems` were separately checked because
  probe5 S6 uses `mainMenuItems`. For both legacy sources, REF and OG fall back
  to the full default menu for pure separators and emit c1 visible/processing;
  there is no precedence difference. S6's remaining two-versus-one popup count
  is the carried REF stacked-popup behavior, with c1 default-menu focus,
  events and processing matched.
- New dual-side regression: **8 tests / 16 host scenarios**, all passing.
  Focused Vitest passed **7 files / 21 tests**; wildcard column-menu specs
  **1396/1396** plus base `column-menu.spec.ts` **12/12**, for **1408/1408**.
  Complete M7 is `ok:true`: Vitest **209 files / 1743 tests**, wire conformance
  **1727/1727** with zero skipped/unexpected/flaky, coverage
  **99.2/97.23/98.85/99.2** statements/branches/functions/lines, gzip
  **44998/9688 B**, parity **1034 total / 101 active / 933 mapped-pending**,
  coverage **0.0977**, zero dirty ledgers and errors `[]`.
- Product/test commit:
  `6d9a82d29a88fb36409e89ce6631669d383fd9b2`. K3/K7 remain REF uncancelled
  hover/remount timer quirks; R1 remains the intentional §13/§111
  menu-to-chooser restore boundary; R4/S6 retain the REF stacked-popup count;
  R7/H2 retain probe geometry or contextmenu event-log boundaries. None is a
  new product defect without a distinct downstream action, visibility or
  reachability consequence.

## 205. Round-197 immovable explicit move tokens

- AGY round197 found that custom root and nested item lists still displayed
  explicit `'moveLeft'` and `'moveRight'` tokens on immovable columns, even
  though the default item builder already omitted its move group. REF 37.0.0
  removes those explicit tokens for `suppressMovable: true` and for
  `lockPosition: true | 'left' | 'right'`, then normalizes separators around
  the removed entries. Activating the OG items could reorder a column that the
  user had marked immovable.
- `buildMenuRequest` now recursively filters move tokens from custom
  resolution input when `menuState.movable` is false. The filter also copies
  and recurses through array-valued `subMenu` definitions without mutating the
  provider's objects; nullish entries and non-array submenu shapes remain for
  the existing engine normalization. Movable columns keep both tokens and
  their established first/last disabled state.
- The root no-op guard still inspects the **raw** list before resolution.
  Consequently, a list containing only move tokens and separators opens the
  zero-option surface with visible/`postProcessPopup` events, whereas a raw
  pure-separator list remains the silent no-op from §204. This distinction is
  covered by the new dual-side regression, as are `getColumnMenuItems`,
  `colDef.columnMenuItems`, Enter activation, nested lists and a movable
  control. Explicit `'pinLeft'` under `lockPinned` is intentionally not gated
  like movement and remains an observable no-op when already pinned.
- The filtering lives in the independent column-menu assembly chunk rather
  than the main-entry engine. An engine implementation increased core gzip
  from **44998 B** to **45008 B**, over the **45000 B** budget, and was
  reverted; the final assembly implementation keeps the main-entry size at
  **44998 B** with compat **9688 B**.
- Original AGY probes now match M1/M2/M4–M7, MC1–MC3 and E3. M3's menu content
  matches, but REF's `lockPosition: true` initial automatic ordering remains
  `['c1','c0','c2']` versus OG `['c0','c1','c2']`. MC4 differs only in Move
  Left enablement and the resulting order beside `lockPosition: 'left'`.
  These are the mapped-pending `lockPosition` automatic-layout and adjacent
  movement constraints, not the fixed token-visibility/execution bug. K5 is
  REF's uncancelled 80ms hover timer; R1/R2 retain only the carried
  contextmenu event-log difference, R8 the stacked-popup count, E1 the
  suppressed-menu Alt+ArrowDown focus target and E8 synchronous
  `postProcessPopup` reentrancy.
- New dual-side regression: **5 tests**, all passing; together with round196
  the focused browser control passed **13/13**. Final wildcard column-menu
  specs were **1401/1401** in 14.4m and base `column-menu.spec.ts` **12/12**,
  for **1413/1413**. The new Vitest file passed **5/5**, and complete M7 is
  `ok:true`: Vitest **210 files / 1748 tests**, wire conformance
  **1732/1732** with zero skipped/unexpected/flaky, product browser
  **139/139**, coverage **99.2/97.23/98.85/99.2**
  statements/branches/functions/lines, gzip **44998/9688 B**, parity
  **1034 total / 101 active / 933 mapped-pending**, coverage **0.0977**, zero
  dirty ledgers and errors `[]`.
- Product/test commit:
  `1ff283827dd1e92aedf56b9702910d1307d8a748`, pushed with matching local and
  remote full hashes. The outcome and probe logs remain under ignored
  `artifacts/reviews/m7/column-menu/`.

## 206. Round-198 nested Shift+Tab steps out one submenu

- AGY round198 found that OG swallowed `Shift+Tab` at every menu depth. REF
  37.0.0 keeps root `Shift+Tab` and forward `Tab` trapped, but at `depth > 0`
  closes the active child layer and restores focus to its parent option.
  This applies to keyboard- and hover-entered children, enabled and disabled
  child options, custom nested lists and the built-in Pin submenu. Repeated
  presses step out one depth at a time; without this transition, OG could
  leave focus in the child and execute the wrong leaf or pin action.
- The existing Tab branch now calls `onCloseSelf()` only for
  `event.shiftKey && depth > 0`, after preventing and stopping propagation.
  It reuses the established parent `closeSubmenu` focus-restoration path and
  does not dismiss the root popup. Root Tab behavior, forward Tab at every
  depth, ArrowLeft/Escape and empty or all-disabled children whose focus
  remains on the depth-0 parent are unchanged. `menu-popup.tsx` is exactly
  **350 lines** and remains in the independent column-menu chunk.
- The new six-test dual-side spec covers nested, Pin and disabled-child
  closure; depth-2 backtracking followed by the correct root action; Pin
  backtracking followed by Sort Ascending; and root/forward-Tab controls.
  Before the fix it was **5 failed / 1 passed in 27.1s**; afterward
  **6 passed in 15.5s**. Original AGY probes now show K1–K10 and ST1–ST12 all
  `MATCH`, and focused Vitest passed **8 files / 26 tests**.
- Probe2 C5 remains the excluded suppressed-chooser initial-focus residual
  `R190_C8`. Probe3 R3 differs only in the internal `postProcessPopup`
  eventSource presentation wrapper versus `columnheader` under a suppressed
  header button; R10 used the old drag-grip coordinate and is a probe
  artifact. Previously classified timer, stacked-popup, contextmenu
  event-log, visual-focus and `lockPosition` boundaries remain unchanged.
- Final wildcard column-menu specs were **1407/1407 in 14.8m** and base
  `column-menu.spec.ts` **12/12**, for **1419/1419**. The passing complete
  M7 run is `ok:true` with all **12/12 checks**: Vitest
  **210 files / 1748 tests**, product browser **139/139 in 30.0s**, coverage
  **99.2/97.23/98.85/99.2** statements/branches/functions/lines, gzip
  **44998/9688 B**, parity **1034 total / 101 active / 933 mapped-pending**,
  coverage **0.0977**, zero dirty ledgers and errors `[]`, vendor provenance
  **2/2**, and wire **1738/1738** with zero skipped/unexpected/flaky in
  **15.8m**.
- Two earlier M7 attempts encountered machine-load and wall-clock browser
  races. The first had 25 failures, mostly launch/input timeouts, and its
  sequential rerun passed 24/25. The second had only the round192
  20ms-hover/immediate-ArrowDown/Enter case fail. A new main-session trace
  showed the ancestor-hover task returning focus to `L0P` before Enter;
  reference repetitions also failed the same assertion, and the scenario had
  passed in the full column-menu run. No historical test or timer semantics
  were relaxed. The third complete run passed as recorded above.
- Product/test commit:
  `6aba71ecc9918857763fb76eb84d5d51c2aa9b45`, pushed with matching local and
  remote full hashes. Outcome, race traces and verification logs remain under
  ignored `artifacts/reviews/m7/column-menu/` and `artifacts/probes/`.

## 207. Round-199 dismissed-parent hover and chooser blank-row clicks

- AGY round199 found two reproducible pointer/keyboard compound defects.
  Re-entering the same open parent scheduled the 80ms grace callback; closing
  the child with ArrowLeft, Escape or Shift+Tab during that window did not
  cancel the callback, which then scheduled a 220ms reopen. The child remounted
  and emitted a duplicate `postProcessPopup({type:'subMenu'})`. Depth-2 SubB,
  keyboard- and hover-entered children and the built-in Pin submenu were all
  affected. A different hovered sibling must retain the original delayed
  transfer, so clearing every hover timer in `closeSubmenu` was not valid.
- The 80ms callback now returns only when the captured `openSub` equals that
  same `itemIndex` and focus has left the child subtree. The existing sibling
  collapse/focus/open path is otherwise unchanged. `menu-popup.tsx` remains
  exactly **350 lines**.
- The chooser label's `flex:1` made its visibility-toggle onClick cover the
  empty right side of the row. REF toggles only from the checkbox or label
  text; blank-row clicking focuses the treeitem and preserves visibility for
  both leaves and groups. The label now uses
  `flex:0 1 auto;min-width:0`, retaining ellipsis for long constrained labels.
  `popup-style.ts` remains **50 lines**.
- The new seven-test dual-side spec covers all three dismissal keys, depth-2
  ArrowLeft, the sibling-hover/Enter control, leaf blank/label clicks and
  group blank click followed by Space. Before the fix it was **6 failed /
  1 passed in 17.8s**; afterward **7 passed in 16.1s** with one worker.
  Focused Vitest passed **8 files / 26 tests**, ESLint and diff checks passed.
  Unchanged AGY probe1 now matches **K1–K10**; probe4 K1/K4a–K4f and C5b match,
  and probe5 K4g–K4i/C5c/C5d match. C5a has identical focus, visibility and
  toggle effects, with only **14px OG versus 16px REF** short-label text
  width. Probe2 C3/C8 and probe5 C3 are the established zero-wait Tab-read
  artifact; settled Tab order matches. R199_R1 `suppressMovableColumns` stays
  mapped-pending, and prior timer/stacking/event-log/focus/`lockPosition`
  classifications are unchanged.
- Final wildcard column-menu specs were **1414/1414 in 14.2m** and base
  `column-menu.spec.ts` **12/12 in 13.7s**, for **1426/1426**. Complete M7
  passed `ok:true` with all **12/12 checks**: Vitest
  **210 files / 1748 tests**, product browser **139/139 in 30.2s**, coverage
  **99.2/97.23/98.85/99.2** statements/branches/functions/lines, gzip
  **44998/9688 B**, **476 modules / 1781 dependencies** with no violations,
  parity **1034 total / 101 active / 933 mapped-pending / 0 excluded**,
  coverage **0.0977**, zero dirty ledgers and errors `[]`, vendor provenance
  **2/2**, and wire **1745/1745** with zero failed/flaky/skipped in **16.0m**.
  Wire gate duration was **960437ms**.
- Product/test commit:
  `8323ab66dd41688ea070999d0cdfcab6eba2346a`, pushed normally with matching
  local and remote full hashes. Outcome and before/after probe logs remain
  under ignored `artifacts/reviews/m7/column-menu/`.

## 208. Round-200 independent review PASS

- AGY round200 returned `PASS` with no confirmed product defect. The main
  session sequentially reran all five unchanged probes and reproduced the
  same matched/non-defect classifications. Focused Vitest passed
  **8 files / 26 tests**.
- Probe1 K1–K9, probe2 C1–C10 and probe5 E7a/E7b all matched. Probe3 R1–R4 and
  R6–R9 matched; probe4 E1–E6 and E8 matched. These cover Space activation,
  hover/click parent reopening, depth-2 ArrowLeft, same-parent grace with an
  actual child-index change, context-menu separators, chooser tree arrows,
  settled Tab and search Clear, Select All/Collapse All, blank-row double
  click, compound layout invalidation, long labels, built-in capability
  tokens, API replacement and header-close focus.
- K10 is the carried REF uncancelled 80ms sibling-hover timer quirk: OG's
  actual ArrowDown navigation clears the pending timer and settles on
  ParentB, while REF returns to ActC. R5 lacks only the carried
  `columnHeaderContextMenu` event-log entry while menus, focus and visibility
  events match. R10 retains only the REF two-versus-one stacked-popup count;
  default replacement and sticky focus match. Probe4 E7 used the old
  drag-grip coordinate and hit OG's Move C1 button; probe5's real header-label
  selectors matched both sides.
- No product or test file changed, so the complete round199 M7 remains the
  latest full verification: **1426/1426** column-menu specs, Vitest
  **210 files / 1748 tests**, product browser **139/139**, wire
  **1745/1745**, gzip **44998/9688 B** and parity **1034 / 101 active / 933
  mapped-pending**, coverage **0.0977**, zero dirty ledgers and errors `[]`.
  Mapped-pending `suppressMovableColumns`, `lockPosition` layout and
  `GridApi.setFocusedCell`, plus all prior timer, stacking, event-log,
  resize, suppressed-chooser focus and visual-highlight residuals, remain
  excluded without a new distinct consequence.

## 209. Round-201 null menu-item provider properties fall through

- AGY round201 found that explicit `null` in any of the four provider
  properties suppressed the menu: `colDef.columnMenuItems`,
  `gridOptions.getColumnMenuItems`, `colDef.mainMenuItems` and
  `gridOptions.getMainMenuItems`. OG treated `null` as selected, normalized the
  non-array value to an empty custom list, and emitted no popup visibility or
  `postProcessPopup` transition. REF treats these **property values** like
  absent settings and continues down the normal provider precedence.
- Resolution now checks both `!== undefined` and `!== null` at those four
  slots. A selected callback's **result** is a separate case: a function
  returning `null`/`undefined`, another non-array value, or an explicit `[]`
  still means an empty custom menu and suppresses the popup. Leaf-level null
  also continues to shadow an inherited `defaultColDef` provider before the
  grid, legacy and built-in-default fallback stages.
- The new focused Vitest file failed **3/3** before and passed **3/3** after.
  The new five-test dual-side spec failed **4/5** before and passed **5/5**
  afterward with one worker. It covers grid-provider fallback and Enter
  activation, `defaultColDef` shadowing, legacy precedence, null main/grid
  providers, runtime clearing, callback-returned null and explicit `[]`.
  Focused dialect/submenu Vitest passed **12 files / 42 tests**.
- All unchanged AGY null probes now match: probe7 V1–V10, probe5 N1–N10 and
  probe6 P6_1–P6_7. Probe4 E3 was the same column-provider null defect and
  also now matches; its other settled cases match. K3/E7 retain the classified
  two-layer remount count and REF stale-timer focus loss, C6 the menu-to-chooser
  retention/focus boundary, R4 the REF stacked-popup count, R5/R7 the
  contextmenu event-log boundary and R6 the retained-chooser boundary.
- Final wildcard column-menu specs were **1419/1419 in 14.1m** and base
  `column-menu.spec.ts` **12/12**, for **1431/1431**. The first complete M7
  attempt had only the known round192 20ms hover/immediate-keyboard wire
  failure; a focused three-repeat run had both REF and OG fail once and pass
  twice. The test and timer were not changed. The final complete M7 is
  `ok:true` with all **12/12 checks**: Vitest **211 files / 1751 tests**,
  product browser **139/139 in 31.2s**, coverage
  **99.2/97.23/98.85/99.2** statements/branches/functions/lines, gzip
  **44998/9688 B**, isolated npm-pack on all three hosts, parity-ledger pass,
  vendor provenance **2/2**, and wire **1750/1750** with zero
  failed/flaky/skipped in **16.1m**. Wire gate duration was **966851ms**.
- Product/test commit:
  `a40b7df213a62793c31b57fa9a39bead2ee7bc7d`, pushed normally with matching
  local and remote full hashes. The outcome, unchanged AGY probes and
  before/after verification logs remain under ignored `artifacts/`.

## 210. Round-202 independent review PASS

- AGY round202 returned `PASS` with no confirmed product defect. The main
  session sequentially reran all five unchanged probes and independently
  obtained **40/42 exact JSON matches** and **42/42 behavioral matches**.
  Focused Vitest passed **12 files / 42 tests**.
- Probe1 K1–K5/K7/K8, probe2 C1–C8, probe3 R1–R8, probe4 D1–D6/D8–D10 and
  probe5 E1–E8 matched. Coverage includes sticky action+submenu activation,
  grace-window sibling clicks and child keyboard input, disabled wraparound,
  submenu separator normalization, empty-search chooser controls, chooser
  Home/End, `contractColumnSelection`, locked visibility and live pinning,
  chooser params and live definitions, explicit tokens on restricted columns,
  cross-surface hide isolation, special-character column ids, live action
  context, provider callback params, resetColumns, Column-object API opens,
  depth-2 Pin/chooser behavior and popup envelopes.
- K6 matches active item, expansion, the single `Act1` action and final
  `HDR:c1` focus, with only REF's carried two-versus-one stacked-popup count.
  D7 matches closure, visibility events and zero errors; only the carried
  `columnHeaderContextMenu` event-log entry is absent on OG. These are not new
  defects, and all prior mapped-pending and timer/focus/resize residuals stay
  excluded.
- No product or test file changed, so round201's complete M7 remains the latest
  full verification: **1431/1431** column-menu specs, Vitest
  **211 files / 1751 tests**, product browser **139/139**, wire
  **1750/1750**, gzip **44998/9688 B**, parity-ledger pass and vendor
  provenance **2/2**.
- Round201 product/test commit:
  `a40b7df213a62793c31b57fa9a39bead2ee7bc7d`. Round201 docs and the round202
  review baseline is `65a6e059c63d9698d36cb0809ef1371346e6818a`; the round202
  outcome and main-session recheck logs remain under ignored `artifacts/`.

## 211. Round-203 independent review PASS with a stale-timer action divergence

- AGY round203 returned `PASS` with no new confirmed product defect. The main
  session sequentially reran all five unchanged probes and obtained **36/40
  exact JSON matches**; focused Vitest passed **12 files / 42 tests**.
- Probe1 K2–K6/K8, probe2 C1–C6/C8, probe3 R1–R3/R5–R8, probe4 D1/D2/D3a/D3b/
  D4–D8 and probe5 E1–E7 matched. Coverage includes all-disabled navigation,
  Space on sticky and non-sticky action+submenu items, root ArrowLeft/Escape
  with a hover child, empty and separator-only child lists, checked submenu
  ARIA, chooser group/leaf Enter and boundary arrows, zero-search and
  suppressed-header-control Tab sequences, layout movement, three-level
  groups, mixed `lockVisible` tri-state state, nested empty layout groups,
  built-in pin/auto-size/nested tokens, live column removal, empty header
  names, dynamic popupParent and resetColumns.
- K1 differs only in an intermediate `postProcessPopup(subMenu)` remount count
  and has the same A1 action/focus result. C7 differs only in REF's stacked
  prior-menu retention and R4 only in the carried contextmenu event-log entry.
- K7 needs an explicit qualification to the reviewer's aggregate “behavioral
  match” wording. After hover transfer to ParentB and ArrowRight during the
  220ms sibling-open window, both sides initially focus B1. REF's uncancelled
  timer then remounts ParentB and drops focus to BODY; the following Enter does
  nothing. OG cancels the stale pending timer, retains B1 and executes it once,
  restoring `HDR:c0`. This is the established REF stale-hover-timer quirk, not
  a reason to reintroduce a timer that steals focus or suppresses the intended
  action. No source change was made.
- No product or test file changed, so round201's complete M7 remains the latest
  full verification: **1431/1431** column-menu specs, Vitest
  **211 files / 1751 tests**, product browser **139/139**, wire
  **1750/1750**, gzip **44998/9688 B**, parity-ledger pass and vendor
  provenance **2/2**.
- Round202 docs and the round203 review baseline is
  `5f8b50d19939a9283ea8c2dd482896eb0cef0b5b`. The round203 outcome and
  main-session recheck logs remain under ignored `artifacts/`.

## 212. Round-204 independent review PASS

- AGY round204 returned `PASS` with no new confirmed product defect. The main
  session sequentially reran all five unchanged probes and obtained **28/37
  raw exact JSON matches**; focused Vitest passed **12 files / 42 tests**.
- Probe1 K1–K8 and probe3 T1–T7 matched. Other matched coverage includes
  chooser ArrowLeft/search Enter/ArrowDown, zero-match and locked-visible
  Select All behavior, live rename and flat/grouped layout transitions,
  unknown/duplicate `columnLayout` ids, `contractColumnSelection`, sticky
  checked items, capability-disabled sort/pin/autoSize tokens, `sortingOrder`,
  popup envelopes, live pin/def mutation, empty-menu header clicks, API
  hide/reopen and pinned-zone move execution.
- C6 and P5_1–P5_3 reproduce `R190_C8` suppressed-chooser initial focus and the
  different key sequences downstream of that starting point; selection,
  visibility and chooser content otherwise match. T8 lacks only the carried
  `columnHeaderContextMenu` event-log entry. D4 differs only in REF's retained
  stacked popup, and P5_5 matches after closing the first menu.
- D1a/D1b/D6 were raw-coordinate misses in the 40-row layout rather than evidence
  of a product defect: D1a/D1b opened no chooser on either host, and direct
  locator handoff in probe5 removed the coordinate problem. No new product or
  test change was made.
- Round201's complete M7 therefore remains the latest full verification:
  **1431/1431** column-menu specs, Vitest **211 files / 1751 tests**, product
  browser **139/139**, wire **1750/1750**, gzip **44998/9688 B**, parity-ledger
  pass and vendor provenance **2/2**.
- Round203 docs and the round204 review baseline is
  `e49053419ef06734a84799411e087f7c91f29736`. The round204 outcome and
  main-session recheck logs remain under ignored `artifacts/`.

## 213. Round-205 review finds and fixes chooser row-center hit area

- AGY round205 returned `PASS` with **30/39 raw exact JSON matches** and no
  reported product defect. The main session reproduced its probe results, then
  investigated C6/C7's raw row-center clicks instead of classifying them solely
  as probe artifacts. This established a real pointer activation-width
  difference in grouped and leaf chooser rows.
- With row bounds `142–440`, REF's label occupied `238–428` (190px), while OG's
  label initially occupied only `182.67–222` (39.33px). At row center `x=291`,
  REF hit the label and hid the group or leaf; OG hit the blank row and only
  focused it. At `x=430` (`row.right - 10`), both sides preserved visibility
  and focused the treeitem. Thus round199's rightmost-blank control remains
  valid, but the label's actual activation box extends through the row center.
- `popup-style.ts` now uses `flex:1` for `.og-chooser-row-label` and
  `padding-right:12px` for the row; `min-width:0`, ellipsis and nowrap remain.
  The OG label right edge became `428`, matching REF in the measured fixture,
  and `x=430` remained non-toggling. No event handler, visibility state or
  keyboard behavior changed.
- The new six-case group/leaf label-center-right spec failed **2/6** before the
  edit, exactly the G1 and C2 center scenarios on OG, and passed **6/6** after.
  Together with round199's seven controls it passed **13/13**. Unchanged AGY
  probe2 then reached **7/8**, with C6/C7 matching; C1 remains the hidden
  closed-icon selector artifact. Focused Vitest passed **12 files / 42 tests**.
- Full round-prefixed column-menu specs passed **1425/1425** and base
  `column-menu.spec.ts` **12/12**, for **1437/1437**. The first complete M7 run
  had only the known round192 20ms immediate-keyboard failure on OG, with
  **1755 passed / 1 failed**. Unchanged three-repeat controls failed all three
  REF runs and two of three OG runs with the same missing action; one OG run
  passed. No test, timeout or timer was changed.
- The complete M7 retry passed `ok:true`, **12/12**: Vitest
  **211 files / 1751 tests**, coverage **99.2/97.23/98.85/99.2%**, product
  browser **139/139**, wire **1756/1756** with zero failed/flaky/skipped,
  gzip **44998/9688 B**, isolated npm-pack and parity-ledger pass, and vendor
  provenance **2/2**.
- Other r205 classifications stay unchanged: D6's reused-id/raw-coordinate
  artifact was superseded by F1/F2; K3 is stale `aria-expanded`; R3 lacks only
  the contextmenu event-log entry; R5/R8 retain stacked-popup, restore-target
  and synchronous hide-reentrancy boundaries; F7 is mapped-pending
  column-group header context menu. Earlier timer, focus, event-log, resize,
  suppressed-chooser and round192 race exclusions remain in force.
- Round205 product/test commit:
  `ca1ef6513b25140a5dfce427c67847427ae58e47`. Round204 docs and review baseline:
  `ae4a8683d0971b832f474c5f7d56589eee3b2002`. The detailed outcome, pre/post
  coordinate maps and verification logs remain under ignored `artifacts/`.

## 214. Round-206 independent review PASS with 38 exact matches

- AGY round206 returned `PASS` with no confirmed product defect. The main
  session reran all six unchanged probes and focused Vitest, obtaining
  **38/38 exact JSON matches** across the five valid scripts and
  **12 files / 42 tests** in the focused unit controls.
- C1–C8 cover flat/grouped layouts and Expand/Collapse All transitions,
  scrollable and deeply nested chooser hit areas, locked-row focus, and chooser
  boundary arrows. K1–K8 cover disabled root/child/hover paths, sticky
  action+subMenu behavior, short hover transfer and child reopen navigation.
  R1–R8 cover hide/replacement APIs, already-satisfied sort/pin tokens, nested
  move tokens, keyboard token activation and compound chooser state changes.
- E1–E8 and S1–S6 cover empty-id behavior, title/Close focus, Shift+Tab and
  separator ownership, chooser params and header-suppress precedence, disabled
  checked ARIA, nested chooser/custom metadata, replacement layout, outside
  click and keyboard search Clear.
- Probe4 remains a superseded probe artifact: D1's `col-id || null`
  serialization turned the same empty id into `null` on REF versus `""` on OG,
  and D2 used a REF-absent `.ag-dialog-title` selector and timed out. The
  unchanged E1 clean control matches. No product or test file changed.
- Round205's complete M7 therefore remains the latest full verification:
  **1437/1437** column-menu specs, Vitest **211 files / 1751 tests**, product
  browser **139/139**, wire **1756/1756**, gzip **44998/9688 B**, coverage
  **99.2/97.23/98.85/99.2%**, parity-ledger pass and vendor provenance **2/2**.
- Round205 product/test commit:
  `ca1ef6513b25140a5dfce427c67847427ae58e47`. Round205 docs and the round206
  review baseline is `7ac1e0c404cad25d35bbed14a725bf4e9e02067b`. The round206
  outcome and main-session recheck logs remain under ignored `artifacts/`.

## 215. Round-207 review PASS with probe-coordinate controls

- AGY round207 returned `PASS` with no confirmed product defect. The main
  session reran all five unchanged probes and focused Vitest, obtaining
  **26/37 raw exact JSON matches** and **12 files / 42 tests**. Every raw
  difference was classified by the original values and targeted controls.
- K1/K3/K4/K6/K7 differ only in `layerCount`: the probe's
  `offsetParent !== null` visibility filter omits OG `position:fixed` child
  layers. Active item, actions and item state match. C3/C6 used
  `row.right - 4`; INV2 proved that this hits REF's right resizer while hitting
  the OG row, and the clean real-Tab controls match.
- R1 retains only the §13/§111 chooser Escape restore-target boundary. R5/M1's
  raw Move Right center was clipped on both sides and hit outside the menu.
  REF then received the press on `HTML` and retained its menu, while OG received
  it inside the grid and closed; this is a coordinate/surface artifact. After
  scrolling the option into view, both sides hit its label, closed the menu,
  restored the header and produced the same column order.
- Other matched coverage includes action+subMenu grace clicks, checked and
  disabled keyboard paths, live chooser layout/ancestry/search/lock changes,
  replacement and popup envelopes, reset state, provider inheritance, radio
  roles, empty and duplicate labels, live pinning and custom popupParent.
  No product or test file changed.
- Round205's complete M7 remains the latest full verification:
  **1437/1437** column-menu specs, Vitest **211 files / 1751 tests**, product
  browser **139/139**, wire **1756/1756**, gzip **44998/9688 B**, coverage
  **99.2/97.23/98.85/99.2%**, parity-ledger pass and vendor provenance **2/2**.
- Round206 docs and the round207 review baseline:
  `523f42a942555aa043b484cc5af055c791d6ce18`. The round207 outcome, hit-path
  probe and main-session logs remain under ignored `artifacts/`.

## 216. Round-208 empty-string column id removal dismissal fixed

- AGY round208 returned `CHANGES-NEEDED` for one reproducible teardown defect.
  Removing a visible column whose valid `colId` is `""` left its menu, and any
  open child layer, mounted. OG emitted no `columnMenuVisibleChanged(false)`,
  retained focus on the stale item and allowed Enter to invoke its old action.
  The same removal with a non-empty id matched REF.
- `create-feature.ts` already used `menuColumnId !== null` to compute whether
  the removed column had been visible, but the final dismissal guard used the
  truthiness of `menuColumnId`. The empty string therefore skipped
  `dismissPopup()`. The guard now uses `menuColumnId !== null`, preserving the
  preceding visible-before-removal condition and the hidden-then-removed
  contract. No timer, focus or store logic changed.
- The new dual-host spec covers API and header-button opens,
  `setGridOption`/`updateGridOptions` removal, an open submenu and the
  hidden-then-removed control. On the old implementation it was
  **3 failed / 5 passed**; all three failures were the active OG empty-id
  cases and included stale `StaleAct`/`SubAct` execution. After the fix, the new
  spec plus round152 removal/focus controls passed **28/28**.
- Unchanged AGY probe5 matched **7/7**, including both empty-id positions and
  all five non-empty controls. Probe6 matched **5/5 exact**: V1–V3 closed all
  layers, emitted the false event and executed no stale action; V4 and V5
  retained their control behavior. Focused Vitest passed
  **12 files / 42 tests**, and gzip remains **44998/9688 B**.
- Other r208 raw differences remain classified rather than refiled: K4's REF
  stale `aria-expanded`, C2's round172 D3 visual checkbox flip with identical
  visibility, C4's tab-guard class name, and R3's too-short 80ms removal wait.
  Probe4 was an initial settle diagnostic. Earlier timer, stacking, event-log,
  restore-target, suppressed-chooser, resize and round192 race exclusions stay
  unchanged.
- Complete M7 passed `ok:true`, **12/12**: Vitest
  **211 files / 1751 tests**, coverage **99.2/97.23/98.85/99.2%**, product
  browser **139/139**, wire **1764/1764** with zero failed/flaky/skipped,
  gzip **44998/9688 B**, isolated npm-pack and parity-ledger pass, and vendor
  provenance **2/2**. Final column-menu coverage including the new eight tests
  and base controls is **1445/1445** in that successful wire run.
- The first wildcard run had only the known round192 20ms race on both REF and
  OG, and its isolated rerun again failed only OG while all 12 base controls
  passed. The standalone full Vitest run also had one concurrent
  `mount-legacy` 5000ms timeout; that file passed **6/6 alone**, and M7's
  coverage run passed all tests. No assertion, timeout or timer was changed.
- Round208 product/test commit:
  `5fdd7e258adcc30de75c41a143dd50b038272be6`.
  Round207 docs and the round208 review baseline:
  `0d5af96e2e13a947ff61ce2cb9f3e3e8845dc0da`. The detailed outcome and pre/post
  probe logs remain under ignored `artifacts/`.

## 217. Round-209 review PASS with no product changes

- AGY round209 returned `PASS` with no confirmed product defect. The main
  session reran all six unchanged probes and focused Vitest, reproducing the
  same classifications: K1–K8 **8/8**, C1–C8 **8/8**, R1–R8 **7/8**, and
  E1–E8 **6/8** exact JSON matches; D1–D5 and D7 also matched.
- R7 retains the synchronous `postProcessPopup` hide-reentrancy boundary:
  events and absence of errors match, while REF leaves the new child layer
  orphaned and OG closes all layers. E7 differs only in the escaped `col-id`
  attribute used by focus serialization; actual event ids, menu/chooser state
  and restoration match. E8 lacks only the carried contextmenu event-log
  entry. D6 is the documented zero-option unknown-token and root-focus
  boundary, with selector-dependent layer counts.
- D8 did not establish a product difference: its `.og-scroll`/`.og-grid`
  lookup failed on the selected fixture and crashed both probe variants.
  The existing round100 test covering menu wheel locking and chooser
  non-locking passed **1/1**, so the supported behavior remains covered.
- Focused Vitest passed **12 files / 42 tests**. New coverage includes
  sticky-action and hover-grace keyboard compounds, eight live chooser
  invalidation/layout transitions, replacement while another surface is open,
  action-driven pin/move, live hide/pin/empty defs, empty-id chooser handoff,
  chooser search/focus and `contractColumnSelection`.
- No product or tracked test file changed. Round208's complete M7 therefore
  remains the latest full verification: **1445/1445** column-menu coverage in
  the successful wire run, Vitest **211 files / 1751 tests**, product browser
  **139/139**, wire **1764/1764**, gzip **44998/9688 B**, coverage
  **99.2/97.23/98.85/99.2%**, parity-ledger pass and vendor provenance **2/2**.
- Round208 docs and the round209 review baseline:
  `cb7ef67b9ab650642bfa9b74a512a11f474b36d2`. The round209 outcome, unchanged
  probe rechecks and wheel-control log remain under ignored `artifacts/`.

## 218. Round-210 review PASS with no product changes

- AGY round210 returned `PASS`; the main session reran all seven unchanged
  probes and focused Vitest. Of 41 scenarios, **31 were exact JSON matches**:
  probe1 **6/7**, probe2 **6/8**, probe3 **3/6**, probe4 **5/8**, probe5
  **6/6**, probe6 **4/5**, and probe7 **1/1**. Focused Vitest passed
  **12 files / 42 tests**.
- C4 remains the carried detached `columnLayout` old-column boundary. Both
  hosts retain the checked detached leaf while `vis.c0 === false`, and the
  group toggle produces the same visibility result; only OG refreshes the
  detached label to `AlphaReborn Column` instead of `Alpha Column`. The extra
  post-leaf-click active-item delta is not a valid same-input comparison: the
  helper searches for `AlphaReborn`, finds no REF row, and skips the click.
- K1/K2 and INV_K2b/INV_K2c confirm a REF focus-loss quirk after ArrowRight
  followed by hover or click back to the parent. Settled menus and parent focus
  match first; REF then falls to `BODY` and stalls, while OG enters `A1`,
  executes it once and restores `HDR:c0`. OG's behavior is correct and must not
  be regressed to copy REF.
- R1/R4/R6 retain only repeated-API stacked-popup, action-driven
  hidden-column/retained-chooser lifecycle and contextmenu event-log
  differences; actions, column state and final header focus match. D5 and S4
  were raw clicks on clipped bottom items, and clean keyboard controls
  D5_clean and S4_keyboard matched exactly.
- Coverage includes empty-id `columnLayout`, real-Tab tree navigation, live
  flat/grouped and lockVisible transitions, contracted search, empty groups,
  long labels and duplicate leaves, disabled/hover submenus, sticky checkbox
  and custom item attributes, pin/reset and multi-sort, explicit actions under
  capability suppressions, header drag/reopen, Alt+ArrowDown and
  contextmenu-to-chooser keyboard handoff.
- No product or tracked test file changed. Round208's complete M7 remains the
  latest full verification: **1445/1445** column-menu coverage in the
  successful wire run, Vitest **211 files / 1751 tests**, product browser
  **139/139**, wire **1764/1764**, gzip **44998/9688 B**, coverage
  **99.2/97.23/98.85/99.2%**, parity-ledger pass and vendor provenance **2/2**.
- Round209 docs and the round210 review baseline:
  `846d7f67581d656ef94cbd5df647fee4201ef006`. The round210 outcome and unchanged
  probe recheck logs remain under ignored `artifacts/`.

## 219. Round-211 review PASS with no product changes

- AGY round211 returned `PASS`; the main session reran all six unchanged probes
  and focused Vitest. The five JSON-comparison probes yielded **36/39 exact
  matches**: C1–C8 **8/8**, K1–K7 **7/7**, R1–R8 **6/8**, D1–D8 **8/8**, and
  E1–E8 **7/8**. Focused Vitest passed **12 files / 42 tests**.
- R4/R5 differ only in REF's `columnHeaderContextMenu` event-log entry for
  suppressed-contextmenu and empty-menu targets. Both hosts close c0's menu,
  emit the same visibility transition and restore `HDR:c1`. E7 retains the
  §13/§111 menu-to-chooser Escape restore target: chooser opening, search
  focus, closing and column state match, then REF leaves `BODY` focus while OG
  restores `HDR:c0`.
- E1's initial 120ms post-`Move Right` raw-coordinate difference did not recur
  in the main rerun. Probe6's 500ms inspection shows the same final
  sort/order/pin state and `columnheader` focus; only header rectangles and
  the normal submenu-arrow text differ in that diagnostic output.
- New coverage includes flat/grouped definitions versus layouts, chooser Tab
  loops, nested search expansion and unknown-only groups, select/filter
  suppression, locked visibility and shared leaves, nested group-name search,
  disabled-click arrows and disabled-sibling hover timers, custom roles and
  checked values, empty-menu replacement, sticky defs replacement,
  pinned-header remount, non-owner removal, move-left across hidden columns,
  sticky/depth-2 activation, contextmenu reopen, auto-size suppression and
  empty-id sort/move/pin/reset/keyboard paths.
- No product or tracked test file changed. Round208's complete M7 remains the
  latest full verification: **1445/1445** column-menu coverage in the
  successful wire run, Vitest **211 files / 1751 tests**, product browser
  **139/139**, wire **1764/1764**, gzip **44998/9688 B**, coverage
  **99.2/97.23/98.85/99.2%**, parity-ledger pass and vendor provenance **2/2**.
- Round210 docs and the round211 review baseline:
  `cddc843737194d151b0253332d9a679420e7c3bb`. The round211 outcome and unchanged
  probe recheck logs remain under ignored `artifacts/`.

## 220. Round-212 review PASS with no product changes

- AGY round212 returned `PASS`; the main session reran all six unchanged probes
  and focused Vitest. Raw exact matching was **39/41**: K1–K8 **8/8**, C1–C8
  **8/8**, R1–R8 **8/8**, P4 **6/8**, P5_1–P5_7 **7/7**, and clean P6_1–P6_2
  **2/2**. Focused Vitest passed **12 files / 42 tests**.
- P4_2 used nonexistent REF `.ag-dialog-title-bar` and crashed on a null click
  box; P6_1 with the real `.ag-panel-title-bar` matched exactly, including
  chooser persistence and search focus. P4_3 used the raw clipped Move Right
  center and retained only the different outside-press/menu-count snapshot,
  with matching pinned state and edge flags. P6_2 scrolled the item into view
  and matched exactly. This remains the round207 R5/M1 hit-target class, not a
  clean move-token defect.
- New coverage includes separator/pointer ownership, disabled and quick-reentry
  keyboard paths, chooser group/leaf Enter and ArrowLeft, search with expansion
  and Select All, external visibility/reset, grouped move synchronization,
  hidden/unknown API opens, cross-surface/idempotent hides, owner hiding and
  suppressed headers, Alt+ArrowDown variants, pin/reset while open, sticky
  owner teardown and single false events, empty-id Column-object opens, plain
  items, nested popup envelopes and dynamic chooser params.
- No product or tracked test file changed. Round208's complete M7 remains the
  latest full verification: **1445/1445** column-menu coverage in the
  successful wire run, Vitest **211 files / 1751 tests**, product browser
  **139/139**, wire **1764/1764**, gzip **44998/9688 B**, coverage
  **99.2/97.23/98.85/99.2%**, parity-ledger pass and vendor provenance **2/2**.
- Round211 docs and the round212 review baseline:
  `f2c2208b4ab8e2658c68a0d3b9e73650b14babd6`. The round212 outcome and unchanged
  probe recheck logs remain under ignored `artifacts/`.

## 221. Round-213 review PASS with no product changes

- AGY round213 returned `PASS`; the main session reran all five unchanged probes
  and focused Vitest. Exact matching was **36/39**, with **39/39 behavioral
  MATCH**: K1–K8 **8/8**, C1–C8 **6/8**, R1–R8 **7/8**, P4_1–P4_8 **8/8**, and
  P5_1–P5_7 **7/7**. Focused Vitest passed **12 files / 42 tests**.
- C1/C7 differ only in active-element serialization for Expand/Collapse All:
  REF uses `DIV` and OG `BUTTON`. Rows, expansion and search state, visibility,
  later group toggles and errors match, retaining the round193 C3/C5/C6 tag
  exclusion. R6 retains only the carried retained-chooser-under-replacement-menu
  dialog and visibility-event boundary; menu state, Escape focus restoration
  and final column state match.
- New coverage includes hover-child separator/disabled input, disabled-parent
  keyboard rejection, depth-1 leaf/disabled ArrowRight, all-disabled depth-2
  navigation, sticky action-plus-submenu compounds, empty/restored defs with an
  open chooser, locked search and live layout/rename/duplicate/ancestry changes,
  direct chooser params and Search Clear, owner move/resize/pin/sort/action or
  removal while open, id-versus-field collisions, nested tokens and popup
  envelopes, nullish checked metadata, custom item metadata, empty submenus,
  chooser End/Home, nested empty groups and Select All after hiding all columns.
- No product or tracked test file changed. Round208's complete M7 remains the
  latest full verification: **1445/1445** column-menu coverage in the
  successful wire run, Vitest **211 files / 1751 tests**, product browser
  **139/139**, wire **1764/1764**, gzip **44998/9688 B**, coverage
  **99.2/97.23/98.85/99.2%**, parity-ledger pass and vendor provenance **2/2**.
- Round212 docs and the round213 review baseline:
  `6df7a876ffe3b3e00ab11085a447b987f9c080a6`. The round213 outcome and unchanged
  probe recheck logs remain under ignored `artifacts/`.

## 222. Round-214 review PASS with no product changes

- AGY round214 returned `PASS`; the main session reran all six unchanged probes
  and focused Vitest. Raw exact matching was **41/44**: E1–E7 **7/8**, C1–C8
  **7/8**, K1–K8 **8/8**, S1–S8 **7/8**, F1–F6 **6/6**, and P6_1–P6_6 **6/6**.
  Excluding the zero-wait S6 timing artifact gives **41/43 exact** and **43/43
  behavioral MATCH**. Focused Vitest passed **12 files / 42 tests**.
- C2 differs only in the bottom tab-guard class string, with identical
  zero-match rows, Select All state, Clear-button traversal and guard focus. E8
  retains only the carried chooser-under-replacement-menu dialog/visibility
  event boundary; its direct `hideColumnChooser()` branch and all menu state
  match. S6 sent Tab/Tab/ArrowDown/ArrowDown without settling: REF stayed on
  Alpha before movement while OG reached Gamma, so later focus snapshots are
  not comparable. F1–F6 use 80ms key intervals and matched exactly across
  reorder, shrink, grouped removal, empty defs and same-length replacement.
- New coverage includes empty/separator/hidden/unknown targets during another
  open surface, restricted sortingOrder and defaultItems params, synchronous
  hidePopupMenu from root/sticky/depth-1 actions, Reset Columns with an
  initially hidden owner, capability-disabled tokens, checked parent activation,
  disabled/timer pointer compounds, multi-sort clear/sort, chooser tree Enter and
  ArrowLeft, flat/grouped layout crossings, locked search and live lockVisible,
  grouped move/collapse, settled row-focus invalidation, expand-all suppression,
  pinned Move Right across a hidden column, no-op hide events and per-column
  header suppression overrides.
- No product or tracked test file changed. Round208's complete M7 remains the
  latest full verification: **1445/1445** column-menu coverage in the
  successful wire run, Vitest **211 files / 1751 tests**, product browser
  **139/139**, wire **1764/1764**, gzip **44998/9688 B**, coverage
  **99.2/97.23/98.85/99.2%**, parity-ledger pass and vendor provenance **2/2**.
- Round213 docs and the round214 review baseline:
  `8ebe62648bbfbfb811f96d95cd03b58c8b01939a`. The round214 outcome and unchanged
  probe recheck logs remain under ignored `artifacts/`.

## 223. Round-215 fixes for chooser dialog focus and custom action value

- AGY round215 returned `CHANGES-NEEDED` for two REF-confirmed differences.
  First, clicking empty space inside the chooser moved focus to `BODY`, so the
  dialog-level Escape handler did not run. The dialog now has `tabIndex={-1}`,
  matching REF's `tabindex="-1"`; the existing row-focus clearing and popup
  close/restoration paths are unchanged. Second, root and nested-submenu custom
  actions received `value: undefined`; the compat action params now use
  `value: null`, as REF does alongside null `node` and `columnGroup`.
- The new six-test dual-host spec was **3 failed / 3 passed** before the edits
  and **6/6 passed** afterward. The round159 unit expectation was corrected to
  the REF value; focused Vitest passed **12 files / 42 tests**. `chooser.tsx` is
  349 lines and the new spec 155 lines, both below the 350-line ceiling.
- All six unchanged AGY probes were reproduced before the fixes and rerun after
  them. V1–V6 and P6_1/P6_2 are exact. Probe1/2/4/5/6 total **25/30 exact JSON
  MATCH**; the remaining differences are classified rather than new defects.
  B3 focuses a concrete treeitem in REF versus the dialog container in OG after
  the empty-area click, but Escape closure, true/false events and final BODY
  focus now match. B6 is submenu-overlap hit-testing with the same eventual
  `LeafC` action, closure and header focus. B7 reaches REF's excluded enterprise
  cell context menu after identical column-menu closure. C7 retains the Expand
  All `DIV` versus `BUTTON` tag, and M2 only duplicates a nested child in OG's
  querySelectorAll serialization while actions, roles, state and events match.
- All standalone column-menu controls passed: **1439/1439** round specs and
  **12/12** base specs. The first complete M7 had only a REF-side round120
  hover/ArrowDown timing failure; that exact test then passed **6/6** across
  three repetitions per host with one worker. The unchanged full retry passed
  **12/12**: Vitest **211 files / 1751 tests**, coverage
  **99.2/97.23/98.85/99.2%**, product browser **139/139**, wire **1770/1770**
  with zero failed/flaky/skipped, gzip **44998/9688 B**, parity-ledger and
  isolated npm-pack pass, and vendor provenance **2/2**.
- Round215 product/test commit:
  `03c37c1450b99ad50b9571b09a9e46f7fe64a32d`; ordinary push matched the remote.
  Round214 docs and the round215 review baseline were
  `950321ca5040cc9ea8605d1d916522355508b699`. The outcome and all main-session
  pre/post verification logs remain under ignored `artifacts/`.

## 224. Round-216 review PASS with no product changes

- AGY round216 returned `PASS`; the main session reran all six unchanged probes
  and focused Vitest **12 files / 42 tests**. Clean completed scenarios gave
  **36/39 exact JSON matches** and **39/39 behavioral MATCH**: F2/F4/F6–F8,
  K1–K6, C1–C7, R1–R5/R7–R11 and E1–E8 matched apart from the listed cases.
- F3 retains only the Collapse All `DIV` versus `BUTTON` tag. R6 retains the
  §13/§111 menu-to-chooser Escape restore target (`BODY` in REF, `HDR:c0` in
  OG) with identical open state and visibility events. F1/F5 add a precisely
  bounded dialog-container Tab difference: after clicking empty dialog space,
  REF's top tab guard ejects forward Tab to `GRIDCELL` and Shift+Tab reaches the
  last treeitem, while OG forward Tab enters Close and Shift+Tab exits. Normal
  control-to-control traversal in F3/F4 matches; this REF focus-exit quirk is
  not to be copied without a new distinct reachability or activation effect.
- Probe2 K7 stopped after K1–K6 because its `.og-header-label` selector does
  not exist; probe4 R1 is the clean replacement and matches. Probe4's first R4
  script likewise used a null hover box after its earlier Escape closed the
  root menu; probe5's independent click/hover/keyboard popup-envelope matrix
  matches. These are probe artifacts, not product defects.
- New coverage includes quick sticky-sibling clicks inside the 80ms grace,
  child navigation during root-hover and parent-reentry timers, disabled and
  all-disabled navigation, seven compound chooser invalidations, header-sort
  and menu-button right-click teardown, popup mouse-event envelopes, switching
  menus/choosers from custom actions, depth-2 chooser handoff, live capability
  and owner-hide changes, `subMenu: null/[]`, chooser params and search text
  edges, empty header names, custom metadata and mixed locked group toggles.
- No product or tracked test file changed. Round215's complete M7 remains the
  latest full verification: Vitest **211 files / 1751 tests**, product browser
  **139/139**, wire **1770/1770** with zero failed/flaky/skipped, gzip
  **44998/9688 B**, coverage **99.2/97.23/98.85/99.2%**, parity-ledger pass and
  vendor provenance **2/2**.
- Round215 docs and the round216 review baseline:
  `149e640d3b43d53a977d4e866f937f9b382cf226`. The round216 outcome and unchanged
  probe recheck logs remain under ignored `artifacts/`.

## 225. Round-217 review PASS with no product changes

- AGY round217 returned `PASS`; the main session reran all six unchanged probes
  and focused Vitest **12 files / 42 tests**. Clean completed scenarios gave
  **37/39 exact JSON matches** and **39/39 behavioral MATCH**: K1–K8, C1–C8,
  S1–S6, R2/R4–R8, E2–E8 and the clean E1/E9 controls matched.
- R1/R3 retain only the carried PC3/PC6 REF stacked-popup boundary when a
  sticky custom action calls `showColumnMenu`. REF keeps the prior layer and
  emits no false event for it; OG replaces its single popup slot. Active item,
  executed action, final header focus and `postProcessPopup` envelopes match.
  Probe5 E1 used clipped raw Choose Columns coordinates and opened no chooser
  on either host; probe6's locator-based E1_clean and E9 matched exactly.
- New coverage includes disabled-parent keyboard paths, depth-2 hover
  navigation, ArrowUp cancellation during the sibling-open timer, sticky
  action+subMenu and Enter/Space/repeated-click activation, grouped/flat chooser
  transitions, empty definitions and all-locked visibility, same-tick
  visibility/rename/add and search invalidation, repeated chooser params,
  no-op Autosize All, brief pointer exit, declarative checked items, nested
  ArrowLeft, special-character ids and HTML-like names, depth-1 reset, depth-2
  hidePopupMenu, contracted expansion state, pinned-right movement and chooser
  order-sync parameter precedence.
- No product or tracked test file changed. Round215's complete M7 remains the
  latest full verification: Vitest **211 files / 1751 tests**, product browser
  **139/139**, wire **1770/1770** with zero failed/flaky/skipped, gzip
  **44998/9688 B**, coverage **99.2/97.23/98.85/99.2%**, parity-ledger pass and
  vendor provenance **2/2**.
- Round216 docs and the round217 review baseline:
  `2a30ea311c91cd986c813804c0c4d6d3081d80b4`. The round217 outcome and unchanged
  probe recheck logs remain under ignored `artifacts/`.

## 226. Round-218 fixes for live focus, restore target and chooser event source

- AGY round218 found that direct `showColumnChooser()` reused the previous
  menu's restore target and event source even after focus moved to a newly
  focused external input, button or header. The first fix made live external
  focus win and limited the old menu anchor to the built-in Choose Columns
  handoff. Main-session V11/V12 and repeated-chooser V4 evidence then showed
  that restore target and `postProcessPopup.eventSource` need separate rules.
- `resolvePopupRestoreTarget` now uses a live non-body element outside
  `.og-column-menu, .og-chooser-dialog`, otherwise the prior restore target.
  `resolvePopupEventSource` returns that external element, or the active menu
  item for a direct menu-to-chooser API call. Chooser self-replacement while
  focus remains in the old chooser falls back to BODY for event source while
  retaining the prior launcher for restoration. Only a handoff with
  `launcherId !== undefined` keeps the old menu anchor. `menu-feature.ts`
  remains exactly 350 lines; no gate limit was changed.
- The new six-scenario dual-host spec was **3 failed / 5 passed** for the
  initial four scenarios, then **2 failed / 10 passed** after the two
  event-source cases were added with only the first fix. Final result was
  **12/12 passed**. The new unit file passed **7/7**, all column-menu Vitest
  passed **98 files / 591 tests**, and historical focus/handoff specs passed
  **33/33**. Changed-file ESLint and `git diff --check` passed.
- After the fixes, V4's second-chooser event source and restore target match;
  V1 and V4 retain only chooser initial-focus placement before closing or
  reopening. V11/V12 emit the active menu item on both hosts, with only class
  serialization and the carried §13/§111 menu-to-chooser Escape restore
  difference. K5/K7/K8, C1/C2 and R7 retain only their previously classified
  REF timer, locked-search transient `aria-checked` and unknown-token
  root-focus details.
- The standalone wildcard/base run finished **1462 passed / 1 failed**; the
  only failure was round192's REF-side 20ms grace case. An unchanged isolated
  three-repeat run gave REF one pass/two failures and OG three failures, all
  with the same empty action array on failure, confirming the known
  host-independent timing race rather than a new restore regression.
- The first complete M7 passed **11/12** checks. Vitest passed **212 files /
  1758 tests**, coverage remained **99.2/97.23/98.85/99.2%**, product browser
  passed **139/139**, size-budget reported **44998 / 9688 B**, and TypeScript,
  ESLint, dependency DAG, dead-code, isolated npm-pack, compat smoke and
  parity-ledger passed. Wire finished **1781 passed / 1 failed**, with only the
  OG round192 20ms case. The unchanged complete M7 retry passed **12/12**:
  wire **1782/1782** with zero failed/flaky/skipped in **16.4m**, vendor
  provenance **2/2**, isolated npm-pack on all three hosts, and parity
  **0 dirty ledgers / 0 errors**. Round218 product/test commit:
  `044d5c697481f5ee99686b5467fb2ab9af5d25f8`; ordinary push matched the remote.
  The round218 outcome and all main-session verification logs remain under
  ignored `artifacts/`.

## 227. Round-219 review PASS with no product changes

- AGY round219 returned `PASS`; the main session reran all six unchanged
  probes sequentially and the same focused Vitest set, **13 files / 49 tests**.
  The five comparator probes gave **28/35 exact JSON matches** on the main
  rerun (AGY reported 27/35 because C6 was non-exact in its run), with every
  primary scenario either exact or covered by an existing classification.
- K2 retains REF's uncancelled hover/remount timer and BODY focus loss. C4
  differs only in a detached/locked no-op group's transient `aria-checked`;
  real `colState` and zero visibility events match. R3 is the §13/§111
  menu-to-chooser replacement/restoration boundary. R4/R5 and D1–D3 are REF
  chooser-reopen or cell-click replacement focus-loss quirks; OG correctly
  focuses the new chooser and preserves the live restore target. E4 differs
  only in activeElement on a non-focusable outside sibling.
- P6_1's original center click left REF on `DIV:row` and OG on
  `GRIDCELL:c0`; both restored their own pre-open element after Escape, but
  the following ArrowRight therefore started from different targets. A
  main-only direct-gridcell-focus control matched exactly, and the copied
  probe finished **3/3 exact**, so this is not a new chooser-close keyboard
  defect.
- New coverage includes sticky/hover/depth-2 keyboard compounds,
  disabled-sibling timers and wraparound, duplicate/ancestry/locked/search
  chooser invalidation, API hide/replace/owner-hide/reopen,
  reset/applyColumnState order sync, field-based `showColumnMenu`, restricted
  sort tokens, minWidth/resizable autosize, pinned-owner reset, custom
  popupParent, empty/separator Alt+ArrowDown and field humanization.
- No product or tracked test file changed. Round218's complete M7 remains the
  latest full verification: **12/12**, Vitest **212 files / 1758 tests**,
  browser **139/139**, wire **1782/1782** with zero failed/flaky/skipped, gzip
  **44998/9688 B**, coverage **99.2/97.23/98.85/99.2%**, parity **0 dirty
  ledgers / 0 errors**, and vendor provenance **2/2**.
- Round218 docs and the round219 review baseline:
  `a1ceff585d7763b2adc4ca6120e9182844e0ec1e`. The round219 outcome, unchanged
  probe recheck logs and gridcell-focus control remain under ignored
  `artifacts/`.
