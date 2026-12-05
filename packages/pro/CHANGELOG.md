# @opengrid-ui/pro

## 0.1.53

### Patch Changes

- Updated dependencies [613d083]
  - @opengrid-ui/core@0.1.53

## 0.1.52

### Patch Changes

- Updated dependencies [8e266fd]
  - @opengrid-ui/core@0.1.52

## 0.1.51

### Patch Changes

- 727541e: Validate spreadsheet status-bar reads and pass cancellation to row sources for summaries, clipboard copies, and chart selections.
- Updated dependencies [727541e]
  - @opengrid-ui/core@0.1.51

## 0.1.50

### Patch Changes

- 6406711: Export virtual row sources to CSV and Excel in cancellable, validated windows. Capture the row source and visible columns at the start of the export.
  - @opengrid-ui/core@0.1.50

## 0.1.49

### Patch Changes

- @opengrid-ui/core@0.1.49

## 0.1.48

### Patch Changes

- 1e0a41e: Validate and retry incomplete flat server blocks. Cancel abandoned viewport reads while retaining blocks shared by current readers, including when ProGrid adds a selection column.
- Updated dependencies [1e0a41e]
  - @opengrid-ui/core@0.1.48

## 0.1.47

### Patch Changes

- 6d67dc3: Apply ProGrid's column value types when parsing pasted spreadsheet values. Blank numeric cells now receive numbers, options keep their configured values, and custom value types can register clipboard parsing.
- Updated dependencies [6d67dc3]
  - @opengrid-ui/core@0.1.47

## 0.1.46

### Patch Changes

- Updated dependencies [c44ed9b]
  - @opengrid-ui/core@0.1.46

## 0.1.45

### Patch Changes

- Updated dependencies [cce29b5]
  - @opengrid-ui/core@0.1.45

## 0.1.44

### Patch Changes

- 5fbf5a0: Speed up single-column numeric sorting in the local ProGrid Worker with stable radix ordering. Equal values keep their input order in ascending and descending sorts.
  - @opengrid-ui/core@0.1.44

## 0.1.43

### Patch Changes

- 8c26b49: Keep column preferences isolated when a grid switches storage keys or adapters. Preserve pending saves when leaving a restored profile, and keep the controls usable in memory when storage cannot be read.
  - @opengrid-ui/core@0.1.43

## 0.1.42

### Patch Changes

- Updated dependencies [6c1130e]
  - @opengrid-ui/core@0.1.42

## 0.1.41

### Patch Changes

- Release alongside OpenGrid v0.1.41.
- Updated dependencies
  - @opengrid-ui/core@0.1.41

## 0.1.40

### Patch Changes

- Keep cross-page selections by stable key and show partial selection in the header. Disable controls for stale pages and select only loaded visible rows in virtual sources.
- Updated dependencies
  - @opengrid-ui/core@0.1.40

## 0.1.39

### Patch Changes

- Drag rows across virtual windows or reorder from the grip with arrow keys, successive clicks, or taps. Preserve the host’s row-move callback and announce each requested move.
- Updated dependencies
  - @opengrid-ui/core@0.1.39

## 0.1.38

### Patch Changes

- Scroll spreadsheet selections and fill handles across virtual windows. Keep the pointer on the owning grid and commit a completed fill as one undoable edit.
- Updated dependencies
  - @opengrid-ui/core@0.1.38

## 0.1.37

### Patch Changes

- Read spreadsheet clipboard selections in bounded windows and begin the browser write within the user's copy action. Superseded copies stop reading, and failed or short windows leave the clipboard untouched.
- Updated dependencies
  - @opengrid-ui/core@0.1.37

## 0.1.36

### Patch Changes

- Retain the active spreadsheet cell when selecting the whole sheet, row or column by keyboard. Keep focus through delayed controlled selection updates and use the full range for clipboard and summary operations.
- Updated dependencies
  - @opengrid-ui/core@0.1.36

## 0.1.35

### Patch Changes

- Expose a visible active cell when keyboard focus enters a spreadsheet and restore the last focused selection after virtual scrolling. Keep the cell focus indicator separate from selection, including when rows arrive asynchronously.
- Updated dependencies
  - @opengrid-ui/core@0.1.35

## 0.1.34

### Patch Changes

- Skip expanded detail panels during spreadsheet navigation, copy, paste, fill, summaries, and chart snapshots. Preserve visual row coordinates and chart categories in master/detail layouts.
- Updated dependencies
  - @opengrid-ui/core@0.1.34

## 0.1.33

### Patch Changes

- Keep the active spreadsheet row visible below sticky headers and above pinned summaries. Keyboard navigation uses the nearest scroll offset for fixed and variable heights, including compressed scroll tracks.
- Updated dependencies
  - @opengrid-ui/core@0.1.33

## 0.1.32

### Patch Changes

- Observe cancellation and sink errors while streaming XLSX output. Flush each compressed batch against sink backpressure, and keep cancellation responsive during large local exports.
- Updated dependencies
  - @opengrid-ui/core@0.1.32

## 0.1.31

### Patch Changes

- Keep debounced searches and partial controlled query confirmations when browser history changes outside the grid's own URL namespace. Continue to replay actual grid history with its original page and request cancellation rules.
- Updated dependencies
  - @opengrid-ui/core@0.1.31

## 0.1.30

### Patch Changes

- Resolve deep formula dependencies with an explicit stack. Preserve incremental recalculation, lazy IF branches, and circular reference recovery in browser Workers and in-process sheets.
- Updated dependencies
  - @opengrid-ui/core@0.1.30

## 0.1.29

### Patch Changes

- Keep keyboard actions, clipboard writes, edits, and drag selection scoped to the active grid in master-detail layouts. Preserve native input interactions inside cells.
- Updated dependencies
  - @opengrid-ui/core@0.1.29

## 0.1.28

### Patch Changes

- Draw signed data bars from a common zero position and show isolated line and area sparkline values. Skip constant bytes in WASM radix sorting and verify sorting and filtering over five million rows in both Workers.
- Updated dependencies
  - @opengrid-ui/core@0.1.28

## 0.1.27

### Patch Changes

- Preserve spreadsheet command order during asynchronous validation, retain focus when editing visible portions of merged cells, and stream XLSX worksheets in workbook tab order. Let users restart a cancelled workbook export while the earlier provider reply is still pending.
- Updated dependencies
  - @opengrid-ui/core@0.1.27

## 0.1.26

### Patch Changes

- Index merged cells and preserve their original coordinates, focus, editing, and keyboard movement across virtual windows. Keep pinned cells interactive and constrain large spans to the scaled scroll track.
- Updated dependencies
  - @opengrid-ui/core@0.1.26

## 0.1.25

### Patch Changes

- Reuse the layout's indexed header row count for viewport calculations. Warm scrolling no longer calls TanStack's full header-group accessor.
- Updated dependencies
  - @opengrid-ui/core@0.1.25

## 0.1.24

### Patch Changes

- Index column offsets and grouped headers so horizontal scrolling only renders the visible columns and their headers. Keep full logical group coordinates for assistive technology while clipping visual bounds to the mounted columns.
- Updated dependencies
  - @opengrid-ui/core@0.1.24

## 0.1.23

### Patch Changes

- Release abandoned server tree requests when the viewport changes. Share active blocks across overlapping windows and capture server queries and projections at submission.
- Updated dependencies
  - @opengrid-ui/core@0.1.23

## 0.1.22

### Patch Changes

- Capture recovering Worker inputs at submission so restarts and transport retries preserve accepted data, view definitions, and edit values even when the host reuses its arrays.
- Updated dependencies
  - @opengrid-ui/core@0.1.22

## 0.1.21

### Patch Changes

- Preserve SpreadsheetML cell text and sheet names during XLSX import and export, including carriage returns, literal escape tokens, shared strings and rich text runs.
- Updated dependencies
  - @opengrid-ui/core@0.1.21

## 0.1.20

### Patch Changes

- Combine saved query fields, live URL values and controlled props in the first ProGrid request. Preserve drafts and split controlled confirmations during startup.
- Updated dependencies
  - @opengrid-ui/core@0.1.20

## 0.1.19

### Patch Changes

- Keep React 17 Ant Design theme keys valid in development when mounting scoped tooltips.
- Updated dependencies
  - @opengrid-ui/core@0.1.19

## 0.1.18

### Patch Changes

- Isolate Ant Design CSS variable theme overrides in React 17 hosts.
- Updated dependencies
  - @opengrid-ui/core@0.1.18

## 0.1.17

### Patch Changes

- Commit controlled query changes once after all fields are confirmed across host renders.
- Updated dependencies
  - @opengrid-ui/core@0.1.17

## 0.1.16

### Patch Changes

- Keep header filter edits in a scoped dialog and commit only the selected column.
- Updated dependencies
  - @opengrid-ui/core@0.1.16

## 0.1.15

### Patch Changes

- Restore keyboard focus in ProGrid category tabs and reset Pro-owned pagination when the host changes the query view.
- Updated dependencies
  - @opengrid-ui/core@0.1.15

## 0.1.14

### Patch Changes

- Export complete ProGrid queries from a fixed-revision workbook snapshot.
- Updated dependencies
  - @opengrid-ui/core@0.1.14

## 0.1.13

### Patch Changes

- Connect ProGrid header reordering to its controlled and persistent column preference. Keep hidden leaves with their groups and export visible columns in pin-pane order.
- Updated dependencies
  - @opengrid-ui/core@0.1.13

## 0.1.12

### Patch Changes

- Summarize large spreadsheet selections inside computed Workers. Preserve custom cell projections with bounded reads, and discard superseded selection results.
- Updated dependencies
  - @opengrid-ui/core@0.1.12

## 0.1.11

### Patch Changes

- Fix declarations for Node16 and NodeNext resolution. Keep published typed array signatures compatible with TypeScript 4.9 and check all shipped declarations in packed React 17–19 hosts.
- Updated dependencies
  - @opengrid-ui/core@0.1.11

## 0.1.10

### Patch Changes

- Reuse valid compute views after display-only edits. Keep a dense JavaScript sort projection for edited numeric cells, and verify columnar paste and recovery across the JavaScript and WebAssembly Workers.
- Updated dependencies
  - @opengrid-ui/core@0.1.10

## 0.1.9

### Patch Changes

- Add result-column visibility and ordering, advanced filters, and drag or keyboard grouping to the pivot sidebar. Apply typed nested filters inside the pivot Worker while reusing projected columns.
- Updated dependencies
  - @opengrid-ui/core@0.1.9

## 0.1.8

### Patch Changes

- Accept already paginated results in ProGrid through `pageData`. Keep the host's request lifecycle and server total, and let the host supply its pager, loading state, retry and export query.
- Updated dependencies
  - @opengrid-ui/core@0.1.8

## 0.1.7

### Patch Changes

- Add inline server-side group expansion through `useServerTree` and a virtual Core tree source. Read blocks by path, retain visible siblings, retry failed groups, and discard late replies when the query changes.
- Updated dependencies
  - @opengrid-ui/core@0.1.7

## 0.1.6

### Patch Changes

- Add opt-in Core column reordering for grouped and pinned virtual grids. Move compatible headers with a mouse or touch drag, two grip activations, or the keyboard, and control the order through the grid's props.
- Updated dependencies
  - @opengrid-ui/core@0.1.6

## 0.1.5

### Patch Changes

- Use a lazily loaded WebAssembly kernel for numeric pivot reducers on large local datasets. Preserve report order, sparse intersections and host-defined reductions, and expose the active backend for each completed report.
- Updated dependencies
  - @opengrid-ui/core@0.1.5

## 0.1.4

### Patch Changes

- Run pivot and formula workflows in on-demand browser Workers. Pivot sessions reuse projected columns across layouts and preserve host-defined aggregates. Formula sessions keep their dependency graph in the Worker and recover acknowledged edits when the transport fails.
- Updated dependencies
  - @opengrid-ui/core@0.1.4

## 0.1.3

### Patch Changes

- Sort and filter ProGrid's large local datasets in a browser Worker. Cache query columns and computed pages, preserve original row objects and refresh the local data when the host replaces its inputs.
- Updated dependencies
  - @opengrid-ui/core@0.1.3

## 0.1.2

### Patch Changes

- Include the agent guide and skill in every package. Open spreadsheet context menus from the keyboard, and use the Charts plugin to turn the current selected range into chart data.
- Updated dependencies
  - @opengrid-ui/core@0.1.2

## 0.1.1

### Patch Changes

- Use Pro column value types for cell edits, including registered editors, and enforce column edit permissions during bulk writes. Typed edits share the existing validation and undo history.
- Updated dependencies
  - @opengrid-ui/core@0.1.1

## 0.1.0

### Minor Changes

- First public OpenGrid delivery. Includes the virtual DOM grid, Pro CRUD, native adapters, spreadsheet transactions, Rust/WASM, incremental formulas, and optional pivot, workbook, and chart plugins.

### Patch Changes

- Updated dependencies
  - @opengrid-ui/core@0.1.0
