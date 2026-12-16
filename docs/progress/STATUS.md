# Status

M0 passed locally and in [GitHub Actions](https://github.com/Han-wangyu/opengrid-ui/actions/runs/47168397857). Nine packages packed cleanly. Three isolated npm hosts checked React 17, 18 and 19 across five React and TypeScript compiler combinations. Each host exercised Arco and Ant Design tooltip, message and modal interactions.

M1 passed locally on 2026-12-04 with Node 22.23.5 and Chromium 159 on Apple M5 Pro. Five browser tests passed, including the last row of a 500,000-row worker dataset, sorting, column resize, pinned columns, and four theme snapshots with scoped portals and locales.

| Production benchmark | Measured | Limit |
| --- | ---: | ---: |
| 50,000-row viewport p95 | 15.2 ms | <30 ms |
| 500,000-row viewport p95 | 10.7 ms | <120 ms |
| 500,000-row worker sort p95 | 65.6 ms | <350 ms |
| 500,000-row scroll | 60.0 fps | ≥58 fps |
| Blank frames and long tasks | 0 and 0 | 0 and 0 |
| Core ESM gzip | 5.5 kB | <45 kB |

Paint measurements begin after data ingestion. CDP traces, raw samples and the exact environment are written under `artifacts/benchmark/`.

M2 passed `pnpm verify:m2` locally. ProGrid provides query schema, abortable requests, opt-in history restore, tabs, column preferences, migration converters, CSV and an Excel export hook. Packed browser samples exercise migration, StrictMode, deep links, back navigation, late preferences and ignored cancellation.

M3 passed `pnpm verify:m3` locally. Browser tests copied and filled TSV ranges, verified IME composition and atomic batch validation, and pasted 180 rows across a 500,000-row worker viewport. The sorted projection kept edits after restart, undo and redo.

M4 passed `pnpm verify:m4` locally. The Rust/WebAssembly artifact measured 10.13 kB gzip. The shared engine contract passed ten outcome cases and Chromium measured a 47.7 ms p95 WASM sort at 500,000 rows on the reference machine. Thirteen browser tests covered trees, dynamic heights, merged cells, row drag, pivot, formulas and native XLSX round trips. See [raw benchmark data](../benchmarks/m4-reference.json).

## GitHub delivery

M5's GitHub gate passed on 2026-12-04. The [v0.1.0 release](https://github.com/Han-wangyu/opengrid-ui/releases/tag/v0.1.0) has nine tarballs and their verified SHA-256 hashes. Core, Pro and Arco installed directly from those public links in a clean React 17 host. The [release commit's CI](https://github.com/Han-wangyu/opengrid-ui/actions/runs/47181143000) passed. The [bilingual site](https://han-wangyu.github.io/opengrid-ui/) loaded the 500,000-row sandbox and formula example over public HTTPS.

The final reference run measured 10.7 ms viewport paint p95 at 500,000 rows, 65.2 ms JS sort p95, 32.3 ms WASM sort p95 and 60.0 fps with zero blank frames and zero long tasks. Core ESM was 12.94 kB gzip. A separate five-million-row, one-column WASM smoke test returned the correct sorted endpoints in 289 ms. See [the final reference samples](../benchmarks/m5-reference.json).

## v0.1.1

Pro's column schema now activates typed spreadsheet editors and enforces column edit permissions for inline and bulk writes. The packed React 17 / Arco browser fixture verifies typed numeric, option, range and registered editors, validation and edit history. React 19 / Ant Design verifies a scoped Chinese editor.

The bilingual benchmark adds a [side-by-side mode](https://han-wangyu.github.io/opengrid-ui/benchmark/?engine=compare) for identical JS and WASM workloads. Playwright verifies that both 500,000-row grids reach the same last row and produce the same first result after sorting, with an independent timing displayed for each engine.

The release candidate passed `pnpm verify:m4` with 39 unit tests, 17 browser tests and the React 17/18/19 packed matrix. The independent 500,000-row Chromium measurements were 4.9 ms viewport paint p95, 65.8 ms JS sort p95 and 48.5 ms WASM sort p95. Scrolling reached 60 fps with zero blank frames and zero long tasks.

The [v0.1.1 release](https://github.com/Han-wangyu/opengrid-ui/releases/tag/v0.1.1) and [GitHub Actions](https://github.com/Han-wangyu/opengrid-ui/actions/runs/47184623290) passed. The remote installation and Chinese side-by-side benchmark were exercised independently.

## v0.1.2

The Charts workflow turns the current spreadsheet selection into a chart after an acknowledged edit. The browser scenario exercises selecting by keyboard, moving focus through the context menu, reading the committed values, building series, and restoring focus to the grid.

All nine packages ship `llms.txt` and the OpenGrid skill inside `dist`. The packed compatibility gate compares both installed files against their repository sources in each supported host.

The `pnpm verify:m4` run passed with 39 unit tests and 18 browser tests. The 500,000-row run measured 17.6 ms paint p95, 66.5 ms JS sort p95 and 33.4 ms WASM sort p95 with 60 fps and zero blank frames or long tasks. Core was 13.37 kB gzip.

## v0.1.3

ProGrid sorts and filters local datasets above 5,000 rows in a browser Worker. It keeps the host's row objects in place, transfers numeric columns, and reuses the computed view on page changes. Browser coverage verifies a 500,000-row packed React 17 / Arco host, a delayed response, manual refresh, data replacement, the remote provider transition, unmount and a failed Worker load.

`pnpm verify:m2` passed with 41 unit tests and 22 browser tests, including the new local Worker performance gate. On Apple M5 Pro with Chromium 159, 500,000 shuffled records measured 116.9 ms p95 for the first sort, 100.4 ms for changing the direction with an existing Worker, and 17.5 ms for the next cached page. See [the raw local samples](../benchmarks/pro-local-v0.1.3.json).

## v0.1.4

The pivot and formula workflows now open Workers on demand. The pivot view reuses projected columns, ignores superseded layouts, and resolves custom reducers on the host. Formula sessions keep their dependency graph in the Worker and recover acknowledged edits after a transport failure.

The browser suite exercises 500,000 pivot rows with both built-in and custom reducers in the packed React 17 / Arco host. It also holds a pivot reply until a newer layout renders and simulates a formula Worker failure with an edit in flight. Both workflows release their Workers when the user leaves the active tab.

`pnpm verify:m4` passed all 44 unit tests, 24 browser tests, the React 17/18/19 packed matrix, and the Rust and WebAssembly gates.

## v0.1.5

Pivot Workers now run numeric reducers through the bundled WASM kernel for eligible datasets above the threshold. Changing layouts reuses projected data and native numeric columns. Browser coverage verifies the WASM backend on 500,000 records and the same report when the asset is unavailable. The native and JavaScript reports agree at 500,000 and 5,000,000 rows, including after transposing the axes.

The documentation pivot example can switch to 500,000 rows and displays the backend of the latest completed report. The release candidate passed 47 unit tests, 25 browser tests, and the native Rust and WebAssembly checks.

The [reference pivot benchmark](../benchmarks/pivot-v0.1.5.json) ran in the packed React 17 / Arco host on Apple M5 Pro with Chromium 159. The following p95 values use five recorded runs per backend and compare the confirmed report from the first animation frame.

| Rows | First report JS | First report WASM | Transpose JS | Transpose WASM |
| ---: | ---: | ---: | ---: | ---: |
| 500,000 | 336.3 ms | 137.6 ms | 281.2 ms | 33.3 ms |
| 5,000,000 | 3,202.5 ms | 1,197.2 ms | 2,565.2 ms | 231.4 ms |

## v0.1.6

Core headers support opt-in column and whole-group reordering through a grip. The same rules apply to mouse or touch drag, successive grip activation, and keyboard arrow moves. Pin partitions and group ancestry are preserved, and a controlled grid waits for the host to apply its order.

The packed React 17 browser fixture checks accepted and rejected controlled moves, focus, resize, sorting, touch, and cancelling a captured drag. The editable 500,000-row sandbox checks auto-scroll through the virtual column window, positional spreadsheet statistics, and Worker values after dropping a column whose original grip unmounted.

The release candidate passed `pnpm verify:m4` with 50 unit tests and 29 Chromium tests, including the packed React 17–19 matrix. The three desktop reorder scenarios also passed in Firefox and WebKit. On the reference Apple M5 Pro with Chromium 159, the 500,000-row viewport measured 10.4 ms p95 and scrolled at 60 fps with zero blank frames or long tasks.

## v0.1.7

The server-side tree expands nested groups inside Core's virtual viewport. It requests blocks for the visible paths, retains loaded siblings during expansion, and offers a retry for a failed branch. Query changes abort pending requests and discard replies that arrive after cancellation.

The packed browser fixtures reach the first and last leaves of a 500,000-row child group with two 16-row blocks for that path. They also verify collapse during a held fetch, request coalescing, branch retry, and rejection of a late reply after a query change. The documentation site includes a bilingual example.

The release candidate passed `pnpm verify:m4` with 55 unit tests, 31 Chromium tests and the packed React 17–19 matrix. Both server tree scenarios also passed in Firefox and WebKit, and through the Bun 1.4.4 test runner.

## v0.1.8

Pro accepts pages already fetched by a host through `pageData`. It renders the supplied page, uses the server total, and delegates query intents and refresh to the host. The fixture also covers a provider change while a previous request is pending.

An isolated legacy-host comparison exercised the original page component and the migrated table with synthetic service responses. All six columns agreed across five page snapshots. The request parameters agreed across eight transitions. Column width persistence, custom cell copying and a late response during filtering passed separately. The internal rollout remains pending.

The release candidate passed `pnpm verify:m2` with 55 unit tests, 33 Chromium tests and the packed React 17–19 matrix. Both host-page scenarios also passed in Firefox and WebKit, and through the Bun 1.4.4 test runner.

## v0.1.9

The collapsible pivot sidebar exposes result columns, advanced filters and the pivot layout. Report columns can be hidden or reordered without recomputation. Draft filters apply together, and typed nested conditions run against cached Worker projections before grouping and aggregation. The documentation example places the panel to the right of the report.

The browser cases exercise drag and keyboard ordering, focus after a move, column visibility, typed set choices and an AND/OR expression over 500,000 rows. The filtered WASM report reuses the projected row and amount columns and receives only the newly referenced status column.

The release candidate passed `pnpm verify:m4` with 60 unit tests, 35 Chromium tests and the packed React 17–19 matrix. The two sidebar scenarios also passed in Firefox and WebKit, and through the Bun 1.4.4 test runner.

## v0.1.10

A display-only edit keeps the current sort and filter order. Editing a dependency rebuilds the view when requested. JavaScript reuses a dense buffer for sorting a typed numeric column with edits.

The 500,000-row browser cases paste across virtual windows on both Worker backends. A second WASM case drops a columnar paste's ACK after the write and verifies replay into a new dataset epoch, a single logical commit, and undo and redo.

An in-process comparison on Apple M5 Pro and Node 22.23.5 measured a 500,000-row edit, same-definition view request, and read of a 384-row window. Across 20 alternating samples per case, JavaScript p95 for a display-only edit fell from 86.83 ms in v0.1.9 to 0.29 ms. For an edit to the sorted column it fell from 185.35 ms to 83.53 ms. These measurements cover the engine calls.

The release candidate passed `pnpm verify:m4` with 62 unit tests, 37 Chromium tests, the packed React 17–19 matrix and native parity. Four spreadsheet scenarios also passed in Firefox and WebKit. The three 500,000-row scenarios passed through the Bun 1.4.4 test runner.

## v0.1.11

Published declarations resolve with Node16 and NodeNext. TypeScript 4.9 can read the row-layout types, and the Ant Design migration adapter references column types through the public package entry.

The packed matrix passes 18 host, compiler, and module-resolution combinations across React 17–19. The ESM probe imports all nine packages and both Core JavaScript subpaths and typechecks every shipped OpenGrid declaration. The same Node16 probe reproduced missing exports and typed array errors on v0.1.10.

The release candidate passed `pnpm verify:m4` with 62 unit tests, 37 Chromium tests and the native parity checks. All three packed browser hosts passed the smoke scenario in Chromium, Firefox, and WebKit. The five modern TypeScript profiles in the React 17 host also passed with Bun 1.4.4 running the declaration checker.

The benchmark enables header sorting after the initial compute view is ready. The browser recovery case now holds the first Worker acknowledgement to test the loading-to-sort transition before the edit retry.

## v0.1.12

The spreadsheet status bar can summarize raw cells in the Worker using the current sorted and filtered view. Custom cell projections retain their accessor and read bounded blocks. A stale summary cannot replace the current selection's statistics.

On Apple M5 Pro with Chromium 159, the median time from Ctrl+A to the status update over 500,000 rows and 28 columns was 983 ms on v0.1.11 and 140 ms on the candidate's JavaScript Worker. The three baseline runs observed main-thread long tasks of 779–786 ms. All three candidate runs returned five values with zero viewport responses or observed main-thread long tasks during the measured interval. The WASM Worker candidate reached a 139 ms median. [Raw measurements](../benchmarks/selection-v0.1.12.json)

The release candidate passed `pnpm verify:m4` with 63 unit tests, 39 Chromium tests, the packed React 17–19 matrix, and native parity. Both large-selection browser scenarios passed in Firefox and WebKit and through Bun 1.4.4.

## v0.1.13

ProGrid header movement and toolbar column settings share the controlled or persisted column order. A moved group keeps its hidden leaves. CSV and Excel exports use the visible columns in their displayed pin panes.

The packed React 17 / Arco scenario moves a group by pointer, reveals a hidden leaf, uses the toolbar to reposition and pin columns, checks both export paths, reloads preferences, and records only one query. The packed React 19 / Ant Design scenario verifies both rejected and accepted controlled changes, Chinese announcements, and keyboard focus.

The release candidate passed `pnpm verify:m4` with 66 unit tests, 41 Chromium tests, the packed React 17–19 matrix, and native parity. Both Pro scenarios also passed in Firefox and WebKit and through Bun 1.4.4.

## v0.1.14

ProGrid can export every row matching the accepted query from a host-owned revision. The workbook handler reads bounded blocks in order. Cancelling or encountering a changed revision prevents the example from saving a workbook and releases the snapshot.

The packed React 17 / Arco browser fixture opens and reads a native XLSX with 1,201 rows from three blocks. During the export it switches category, hides a column, and advances the source revision. The workbook keeps the opening column order, rows, and revision. A second scenario verifies cancellation and rejection of a mismatched block.

The release candidate passed `pnpm verify:m4` with 69 unit tests, 43 Chromium tests, the packed React 17–19 matrix, and native parity. Both export scenarios also passed in Firefox and WebKit and through Bun 1.4.4.

### Delayed export providers

The toolbar now accepts a new Excel export as soon as the user cancels. The packed React 17 tests hold either the snapshot opener or the first block reader after abort, export the new revision, then release the old reply. They check that each snapshot closes once and that only the new workbook downloads. [Cancellation contract](../specs/pro-crud.spec.md#full-query-excel-export)

## v0.1.15

ProGrid's category tabs move focus with the arrow keys, Home and End. Each visible category level has a single stop in the tab order, and the grid panel is labelled by the deepest selected category.

The packed React 17 / Arco fixture navigates nested categories from page two and checks both the page and scroll reset. The React 19 / Ant Design fixture verifies that rejected keyboard intents keep the selected category and visible rows, then applies a host-driven change in one page-one request. The query tests also cover host-controlled pages and equivalent sort definitions.

The release candidate passed `pnpm verify:m4` with 70 unit tests, 45 Chromium tests, the packed React 17–19 matrix, and native parity. Both new browser scenarios also passed in Firefox and WebKit and through Bun 1.4.4.

## v0.1.16

Header filters open a schema input beside the header in the owning grid's theme scope. Applying or clearing a column changes only its committed filter and retains the query form's other drafts. Escape and explicit actions return focus to the trigger.

The packed React 17 / Arco fixture applies a header filter from page two, confirms the page reset and draft isolation, and clears the filter while another grid is adjacent. The React 19 / Ant Design fixture checks a narrow viewport, dark theme, Chinese controls, scoped Escape handling, and outside dismissal.

The release candidate passed `pnpm verify:m4` with 72 unit tests, 47 Chromium tests, the packed React 17–19 matrix, and native parity. Both new browser scenarios passed in Firefox, WebKit, and through Bun 1.4.4.

## Scroll heap benchmark

The 500,000-row scroll gate samples the renderer's JavaScript heap during the measured frame interval. On Apple M5 Pro, Node 22.23.5 and Chromium 159.0.8154.6, the JavaScript Worker run peaked at 39.0 MiB across 1,085 samples. The Rust/WASM Worker run peaked at 61.2 MiB across 1,087 samples. Each run reached 60.0 fps with zero blank frames and zero long tasks. [Reference measurements](../benchmarks/scroll-heap-reference.json)

The trace parser tests cover missing markers, missing data, and counters from another thread or time window. `pnpm verify:m5` passed with 74 unit tests, 47 Chromium tests, native parity, and both scroll traces.

## v0.1.17

The query controller now waits for the complete set of controlled acknowledgements before committing a multi-field intent. The packed React 17 / Arco and React 19 / Ant Design fixtures acknowledge category and page in opposite orders. Each fixture keeps the prior rows and URL until confirmation, then records one request and one browser history entry.

Controller tests verify an acknowledged page reused by a newer intent, accepted filter canonicalization and draft preservation, host overrides and independent sorting, and a split history replay without an extra history entry.

The release candidate passed `pnpm verify:m4` with 81 unit tests, 49 Chromium tests, the packed React 17–19 matrix, native parity, and both scroll gates. Both new browser scenarios passed in Firefox and WebKit and through Bun 1.4.4.

## v0.1.18

React 17 Ant Design hosts with CSS variables enabled can mount explicit light and dark grid themes together. Each override gets a stable instance key, retains the host's variable prefix, and passes its key to native controls and tooltips. Host mode inherits the host key.

The packed React 17 / Ant Design 5.29.3 fixture verifies the native backgrounds and grid tokens in both mount orders, the tooltip scope, and a theme change that keeps the same instance key. The React 19 CSS-variable path and Ant Design 5.0 theme path are also verified.

The release candidate passed `pnpm verify:m4` with 81 unit tests, 51 Chromium tests, the packed React 17–19 matrix, native parity, and both scroll gates. Both new browser scenarios also passed in Firefox and WebKit and through Bun 1.4.4.

## v0.1.19

The Ant Design adapter applies the theme and popup container through one ConfigProvider. React 17 host mode carries its inherited key into that provider. This keeps distinct native colors and scoped popups while clearing the Ant Design missing-key development warning.

The packed React 17 development test reproduces the warning on v0.1.18 and verifies all three theme modes on the candidate. The candidate passed `pnpm verify:m4` with 81 unit tests and 52 Chromium tests. The three CSS variable scenarios also passed in Firefox and WebKit and through Bun 1.4.4.

## v0.1.20

The first ProGrid commit merges saved filters, the current URL and the latest controlled values before loading rows and counts. The startup controller preserves linked pagination, unapplied form edits and pending controlled confirmations. The restore deadline and an explicit query can each end the wait, and the first commit replaces the URL.

The packed React 17 / Arco and React 19 / Ant Design scenarios switch data providers while a saved search is pending. Both keep page two and commit one request, one count and one URL replacement. A separate React 19 development run observes two StrictMode effect setups and one saved query read.

The release candidate passed `pnpm verify:m4` with 87 unit tests, 54 Chromium tests, the React 17–19 packed matrix, native parity and both scroll gates. The two startup scenarios also passed in Firefox, WebKit and through Bun 1.4.4.

`pnpm verify:m5` verified the [public release](https://github.com/Han-wangyu/opengrid-ui/releases/tag/v0.1.20), its nine package checksums and the deployed site. The [release commit's CI](https://github.com/Han-wangyu/opengrid-ui/actions/runs/47235154081) passed.

## Benchmark payload

`pnpm verify:bench` records packaged entry sizes and the first-use page payload in `artifacts/benchmark/payload.json`. The WASM benchmark and M5 gate record the WASM path alongside the default JS path.

| v0.1.20 payload | Gzip |
| --- | ---: |
| Core ESM entry | 17.53 kB |
| Default Core Worker | 2.88 kB |
| Arco adapter ESM entry | 0.95 kB |
| Ant Design adapter ESM entry | 1.35 kB |
| Cold 500,000-row benchmark with JS | 256.27 kB |
| Cold 500,000-row benchmark with WASM | 267.39 kB |

Entry sizes are measured on the individual distributed files with external imports. The cold browser scenarios include the app shell, bundled host dependencies, styles and the selected Worker through the first populated viewport and font readiness. Gzip totals sum each response compressed separately at level 9 using the reported runtime and zlib version. [Reference asset breakdown](../benchmarks/payload-v0.1.20.json)

## v0.1.21

The XLSX writer preserves carriage returns, XML control characters and literal escape tokens. The reader decodes shared strings, inline rich text, cached string values and sheet names. The unit tests verify the exported XML, independent rich text runs, phonetic annotations and round-trip cell values.

An XlsxWriter-generated fixture verifies the documentation import workflow with line endings, literal escape tokens and multilingual rich text. The release candidate passed `pnpm verify:m4` with 89 unit tests, 55 Chromium tests, the React 17–19 packed matrix, and native parity. The new browser case also passed in Firefox, WebKit and through Bun 1.4.4. [Workbook text contract](../specs/excel.spec.md)

## v0.1.22

Recovering Workers capture the submitted dataset, view definitions, edit values and read ranges. Reusing host buffers and parameters preserves the accepted rows and sort after a restart. A lost acknowledgement retries the same edit values with the same transaction ID.

The packed React 17 browser fixture reuses the host buffers before restarting its Worker. The release candidate passed `pnpm verify:m4` with 92 unit tests, 56 Chromium tests, the React 17–19 packed matrix and native parity. The new fixture also passed in Firefox, WebKit and through Bun 1.4.4.

On Apple M5 Pro with Node 22.23.5 and Chromium 159.0.8154.6, the 500,000-row editable benchmark ingested the dataset and opened its first view in 42.8 ms p95 with JS and 43.9 ms p95 with WASM. The v0.1.21 runs measured 42.1 ms and 43.8 ms. Each engine and release used five measured loads after one warm-up. [Recovery contract](../specs/wasm-protocol.spec.md)

## v0.1.23

Server tree blocks keep running while a viewport or a direct read needs them. Folding a branch or jumping away from a pending window cancels abandoned requests. The tree retains completed blocks and ignores late results from cancelled reads. Queries and projections are captured at submission, and a changed query starts a new view even when the host reuses its object.

The packed React 17 browser fixture verifies a cancelled fold, a jump over a delayed middle window, and the last leaf of a 500,000-row branch. React 19 verifies retry and a late response after changing the filter on the same query object. Both scenarios passed in Chromium, Firefox, WebKit and through Bun 1.4.4. The release candidate passed `pnpm verify:m4` with 95 unit tests, 56 Chromium tests, the React 17–19 packed matrix and native parity. [Server row contract](../specs/ssrm.spec.md)

## v0.1.24

Core binary-searches center columns and resolves grouped headers from the mounted leaves. A clipped group keeps its logical ARIA index and span for the entire group segment in its pane. The packed React 17 fixture scrolls through 2,002 columns and checks both pins, the clipped group and the final column in Chromium, Firefox and WebKit. The new case also passed through Bun 1.4.4.

On Apple M5 Pro with Chromium 159, a separate React 17 production fixture with 24,002 columns measured a synchronous scroll update p95 of 7.9 ms, down from 25.0 ms with v0.1.23. Each version used 150 measured jumps and checked that the destination header and body cell mounted on every jump. The measurement covers the scroll event through DOM update. [Raw samples and method](../benchmarks/wide-columns-v0.1.24.json)

The release candidate passed `pnpm verify:m4` with 98 unit tests, 57 Chromium tests, the React 17–19 packed matrix and native parity. The 500,000-row JS view measured 6.0 ms viewport paint p95. The JS and WASM scroll passes both reached 60 fps with zero blank frames and zero long tasks.

## v0.1.25

Core computes the viewport's header row count with the column layout, so scroll updates can reuse it without calling TanStack's full header-group accessor. A test covers a grouped grid with every column pinned and an empty center pane.

Three alternating React 17 production runs on the same 24,002-column fixture measured 9.2 ms p95 for v0.1.24 and 1.0 ms for v0.1.25. The target header and cell were present after all 150 measured jumps in each version. `pnpm verify:m4` also passed with 99 unit tests, 57 Chromium tests, the packed compatibility matrix and native parity. [Raw samples and method](../benchmarks/wide-columns-v0.1.25.json)

The out-of-order query fixture now holds and releases stale replies explicitly. `pnpm verify:m5` passed with the public v0.1.25 tarballs and the deployed documentation. The isolated React 17 / Arco 2.62.1 legacy host passed with the same published packages.

## First npm registry release

All nine `@opengrid-ui` packages at v0.1.25 are public on npm. The registry tarballs match the GitHub release checksums. A clean npm install resolved all nine packages from the registry with strict peer dependencies on React 17 and passed the TypeScript 4.9 Node16 import check. `pnpm verify:m5` now checks the deployed documentation and both public distribution channels. [npm organization](https://www.npmjs.com/org/opengrid-ui)

GitHub Actions passed the release preflight against the same tagged assets. [Publishing workflow](../releasing.md)

## v0.1.26

Core indexes merged cells and keeps the logical anchor for paint, ARIA, keyboard navigation, selection and edits. The viewport keeps both pinned panes interactive and clips large merges to the physical scroll track. In a React 17 fixture covering 499,998 rows, the initial scroll area fell from 18,000,036 px on v0.1.25 to 8,000,036 px in Chromium, and the final row remains reachable.

A follow-up keeps the editor inside the visible pane and focuses it without shifting the viewport. The regression checks the editor bounds, scroll coordinates, and committed anchor after opening a partially visible merge. The follow-up and delayed export cases passed `pnpm verify:m4` with 112 unit tests and 61 Chromium tests. [Editor placement decision](../adr/0029-keep-the-merged-editor-in-view.md)

`pnpm verify:m4` passed 111 unit tests, 59 browser tests, the packed React 17–19 and TypeScript matrix, and the native engine checks. Both merged-cell scenarios also passed in Firefox and WebKit and through Bun. [Merged-cell contract](../specs/core-engine.spec.md#merged-cells)

## Spreadsheet command ordering

Core queues inline edits, paste, fill, undo and redo before asynchronous validation or submission. A packed React 17 test holds an inline validator while two pastes and an undo arrive. It checks that undo restores the first pasted value and that redo applies the second paste. [Edit contract](../specs/core-engine.spec.md#edit-and-selection-contracts)

## Follow-up

- The isolated legacy-host pilot passed. An internal rollout and its production regression result remain pending.

## Workbook tab order

An XlsxWriter workbook with its second worksheet stored first in the ZIP reproduced incorrect first-tab imports in the packed React 17 host. The workbook reader now follows tab order and part relationships. Additional tests cover cancellation between rows and confirm that ending iteration leaves a later worksheet unopened. [Workbook import contract](../specs/excel.spec.md)

On Apple M5 Pro with Node 22.23.5, an 8.82 MB workbook stored a 500,000-row worksheet before its one-row first tab. Reading that first tab took 1,499.40 ms median and visited 500,001 rows with v0.1.26. The indexed reader took 3.66 ms median and visited one row. `pnpm verify:m4` passed 113 unit tests, 60 Chromium tests, the packed compatibility matrix, and native engine checks. [Samples and method](../benchmarks/workbook-tab-order.json)

## v0.1.27

The release combines ordered spreadsheet writes, stable merged-cell editor focus, tab-ordered XLSX import, and cancellation of delayed workbook exports. `pnpm verify:m4` passed 114 unit tests and 63 Chromium tests. npm release preflight can run directly from the tagged revision. [Release procedure](../releasing.md)

## Five-million-row numeric views

The packed React 17 / Arco browser tests exercise both Workers with five million rows. They check the first and last windows of the sorted view, the 100,000 matching rows after a two-bucket filter, the filtered first and last windows, and a full descending sort.

On Apple M5 Pro with Chromium 159, skipping constant radix bytes lowered WASM p95 from 677.5 ms to 596.3 ms for the first ascending sort and from 248.6 ms to 182.5 ms for descending on the resident dataset. The combined filter and sort measured 48.7 ms p95. Each case uses five timed runs after one warmup. The WASM artifact measures 10,316 bytes with gzip level 9. [Raw samples and method](../benchmarks/engine-scale.json)

`pnpm verify:m4` passed 114 unit tests, 65 Chromium tests, the packed compatibility matrix, Rust tests, and engine parity.

## Inline chart rendering

Signed data bars now share a zero position and extend in opposite directions. Empty and zero-valued cells show no bar. Line and area sparklines retain isolated observations alongside gaps, and zero-height columns stay blank.

The packed React 17 tests sample rendered pixels for both regressions. The live formula example shows a signed data bar when quarter amounts change. The cases passed in Chromium, Firefox, WebKit, and through Bun. [Chart contract](../specs/charts.spec.md)

## v0.1.28

The release combines the inline chart corrections with faster native numeric sorting and the five-million-row Worker verification. [Release procedure](../releasing.md)

## Nested spreadsheet input

In a packed React 17 master-detail grid, pasting in the detail sheet previously changed the selected cell in both grids. Keyboard navigation also changed the parent selection, and a drag could treat a detail row as a master row. Core now scopes input and drag coordinates to their grid. Native inputs retain their own clipboard and context menu behavior.

The three regressions passed in Chromium, Firefox, WebKit, and through Bun 1.4.4. `pnpm verify:m4` passed with 115 unit tests, 70 Chromium tests, the packed compatibility matrix, Rust parity, and the performance gates. [Input ownership decision](../adr/0032-scope-spreadsheet-input-to-its-grid.md)

## Deep formula dependency chains

A reverse-ordered chain of 20,000 cells produced `#REF!` in both the in-process sheet and the packed formula Worker. Formula evaluation now resolves cell references with an explicit stack, and resumes dependent formulas with their inputs. The regression checks the initial result, incremental recalculation after changing the root, a conditional circular reference, and successful recalculation after removing the cycle.

`pnpm verify:m4` passed with 116 unit tests, 71 Chromium tests, the packed compatibility matrix, Rust parity, and the performance gates. [Formula dependency decision](../adr/0033-evaluate-formula-dependencies-iteratively.md)

## Query history isolation

A history traversal in a second grid cancelled the first grid's pending auto-search. A host drawer traversal also invalidated a partially acknowledged controlled query. The Pro controller now compares each decoded location with its last observed query key before replaying the entry.

Packed React 17 and React 19 cases cover both regressions, and stale responses after a deep-link Back and Forward traversal. All three cases passed in Chromium, Firefox, WebKit, and through Bun 1.4.4. `pnpm verify:m4` passed with 117 unit tests, 74 Chromium tests, the packed compatibility matrix, Rust parity, and the performance gates. [Query history decision](../adr/0034-replay-only-grid-query-history-changes.md)

## Workbook export cancellation

An already cancelled workbook could complete. Cancellation during a blocked row or sink could wait indefinitely. The writer now follows one export lifetime, flushes ZIP batches against sink backpressure, and yields between processing slices during long local exports. Only a complete archive reaches the sink's close step.

The packed React 17 case cancels a 50,000-row export while it is writing. All five workbook export cases passed in Chromium, Firefox, WebKit, and through Bun 1.4.4. Openpyxl 3.1.5 independently read the in-memory and streamed output and checked both sheets, merged headers, widths, styles, and scalar values. `pnpm verify:m4` passed with 121 unit tests, 75 Chromium tests, the packed compatibility matrix, Rust parity, and the performance gates. [Workbook cancellation decision](../adr/0035-propagate-workbook-export-cancellation.md)

## Keyboard row visibility

In the packed React 17 host, v0.1.32 left the active cell 14 px behind a pinned footer with fixed row heights and 20 px behind it with variable heights. In the 500,000-row fixture, an upward move left 14 px behind the sticky headers. Core now scrolls only as far as needed to reveal the target row, using the scaled track when necessary.

Three browser cases verify the mounted ARIA active cell, retained grid focus, and bounds against the sticky panes. Both nearby moves and keyboard jumps to the first and last rows are covered. The new cases and two existing merged-cell regressions passed in Chromium, Firefox, WebKit, and through Bun 1.4.4. [Keyboard row visibility decision](../adr/0036-reveal-keyboard-rows-inside-the-viewport.md)

## Spreadsheet operations across expanded details

In the packed React 17 host, v0.1.33 lost its active descendant on the first downward move across a detail. Copy repeated the master value, and the third pasted line reached the second data row. The spreadsheet now uses the next data cell for navigation and consecutive data rows for clipboard, fill, summaries and chart snapshots. Public coordinates describe the visual row layout.

The browser regressions verify Arrow and Tab moves, exact copied TSV, selection totals, consecutive paste, fill, undo and redo. Along with the existing nested-grid, chart and keyboard-window cases, 33 checks passed across Chromium, Firefox and WebKit. Bun 1.4.4 passed the same 11 cases with its Playwright runner. [Detail row decision](../adr/0037-skip-detail-panels-in-spreadsheet-operations.md)

## Spreadsheet keyboard entry

The packed v0.1.34 grid had no active descendant when entered with an empty selection, after a virtualized cell was unmounted before focus return, or when the initial async rows appeared. The spreadsheet now exposes the visible entry cell and its focus ring immediately when rows arrive. Keyboard entry reveals the last selected cell, including across both virtual axes. Pointer activation and keyboard access to header controls passed the same regression suite.

The 54 cross-browser checks covered focus entry, return, delayed rows, merges and nested grids. Bun 1.4.4 passed the same 18 cases with its Playwright runner. Chromium's accessibility tree resolved the active cell during initial focus, a virtualized return and a delayed load. [Focus decision](../adr/0038-restore-spreadsheet-focus-across-virtual-windows.md)

## Keyboard bulk selection

Select All on v0.1.35 sent the active cell to the far corner of a 500,000-row grid, where the virtualizer had no mounted cell to reference. The sheet retains the active cell when a whole sheet, row or column is selected. A controlled host can adopt the full range later using the same endpoint coordinates. Clipboard and status summaries use the full range, and editing and arrow navigation use the active cell.

The Worker cases select 14 million cells with one summary request and keep the active descendant and viewport in place. React 17 cases exercise whole-row and whole-column shortcuts, a full-column clipboard copy and a delayed controlled selection followed by editing. The related 48 checks passed in Chromium, Firefox and WebKit. Bun 1.4.4 passed the same 16 cases with its Playwright runner. [Bulk selection decision](../adr/0039-retain-the-active-cell-during-bulk-selection.md)

## Bounded clipboard copy

The JS and WASM clipboard regressions copy a full 500,000-row column, check every returned value and record one Worker window in flight per copy. Additional cases confirm that a newer copy supersedes a pending read and that a short block cannot publish partial TSV. The related 45 checks passed across Chromium, Firefox and WebKit, and the same 15 cases passed through Bun 1.4.4. [Clipboard copy decision](../adr/0040-copy-spreadsheet-ranges-in-bounded-windows.md)

On the Apple M5 Pro reference machine, copying 50,000 rows across 28 columns used 43 windows of up to 1,170 rows. Across three Chromium runs, the median sampled additional renderer JS heap fell from 48.0 MiB to 24.7 MiB. Median collection time rose from 160.1 ms to 184.4 ms. The longest sampled main-thread task fell from 105 ms to 59 ms, with zero long tasks in two of the candidate runs. [Raw samples and method](../benchmarks/clipboard-copy.json)

## Trusted publishing and public downloads

npm accepted all nine v0.1.37 packages with GitHub Actions provenance. The workflow's original verification window expired while the registry was processing the uploads. Verification now waits for each version manifest and tarball, checks the downloaded bytes, and can run independently after an accepted upload. A targeted check reproduced the manifest arriving before its tarball, then verified the retry and rejection of changed tarball bytes. [Publishing procedure](../releasing.md)

## Spreadsheet edge scrolling

In v0.1.37, holding the fill handle at the lower edge of a 500,000-row grid left both Workers at the initial scroll offset. The center pane also stayed in place during a horizontal selection drag. The grid now owns the pointer across mounted windows and maps the moving viewport to logical selection coordinates. [Drag gesture decision](../adr/0041-drag-spreadsheet-ranges-across-virtual-windows.md)

The packed browser cases exercise scrolling past the original cell, undo and redo in both Workers, vertical reversal between sticky panes with variable row heights, and Escape cancellation after scrolling. The 57 related checks passed across Chromium, Firefox and WebKit. Bun 1.4.4 passed the same 19 cases with its Playwright runner.

## Virtual row reordering

The published v0.1.38 Core package left the viewport at scroll offset zero during a hold at the lower edge of a 500,000-row grid. An arrow key on a row grip left the row in place. Row reordering now shares the spreadsheet's pointer capture and body-edge scrolling. The host still receives row IDs and visual indices through `onRowMove`. Arrow keys move one data position. Two successive grip activations move to a selected destination without a drag. [Row reordering decision](../adr/0042-reorder-rows-across-virtual-windows.md)

## ProGrid row selection

The packed v0.1.39 host exposed no partial selection state and left its page control active on stale results. The virtual source had no way to select the loaded viewport from the header. ProGrid now keeps selected keys across pages, disables stale row actions and uses the source's canonical IDs for the visible window. Four packed React 17 and Arco regression cases pass in Chromium, Firefox and WebKit. [Row selection decision](../adr/0043-scope-batch-selection-to-the-displayed-result.md)

## Streaming import cancellation

The v0.1.40 CSV reader waited for a stalled source after cancellation and still returned a buffered second row. It also interpreted a suffix after a closing quote as part of the field. The reader now stops pending and buffered input, returns its stream lock, and rejects the malformed field. Five targeted regressions pass. The documentation example cancels and releases a superseded or cancelled import while keeping the last complete preview. The related 18 checks passed across Chromium, Firefox and WebKit. [Import decision](../adr/0044-cancel-streaming-import-at-the-source.md)

## Release versioning

Applying a patch Changeset on the v0.1.41 source advanced one public package and left both guides pointing at v0.1.41. `pnpm release:version` now applies the same Changesets plan to the nine public packages and sets the installation URLs from their shared version. An isolated patch and minor rehearsal applied the minor version to all nine, wrote the affected changelogs and left both private apps unchanged. A second invocation kept the same files. CI and release packaging reject version or guide drift. [Release versioning decision](../adr/0045-use-one-changesets-release-version.md)

## Column preference profiles

Four cases reproduced preference leakage, premature writes and lost edits in the packed v0.1.42 React 17 host. A fifth case exercised a new grid instance opening a profile while the old instance was saving it. A key and storage adapter now have their own restore state and an ordered write queue. The grid flushes pending saves when leaving a restored profile. A failed restore leaves the preferences usable in memory. The new cases and existing CRUD and column-order cases passed 39 checks across Chromium, Firefox and WebKit. [Profile isolation decision](../adr/0046-isolate-column-preferences-by-profile.md)

## Pro local numeric sorting

ProGrid runs unfiltered single-column numeric sorts in its local Worker with stable radix ordering. The fast path keeps tie order for signed zeros, fractional values and infinities. Mixed values, NaN, filtered views and multiple sort columns use the general query comparison.

The same React 17 / Arco production fixture alternated between v0.1.43 and the rebuilt Pro package on Apple M5 Pro with Chromium 159. Each run used ten measured events after one warm-up. Cold sort p95 went from 495–540 ms to 171–208 ms, and reverse sort p95 went from 544–562 ms to 62–77 ms. Both candidate runs met the 350 ms budget. [Raw measurements](../benchmarks/pro-local-numeric-sort.json)

## Bounded chart selection reads

The v0.1.44 chart menu requested the full selected range in one source call. Slow reads also replaced the chart after a newer action or a source change. The selection snapshot now uses the clipboard window reader, rejects short windows, and can finish cancellation while the source is still processing a request.

The packed React 17 host charts 500,000 rows across 123 windows, validates both series endpoints, and checks short reads and held results. The four new cases and related chart and clipboard scenarios passed across Chromium, Firefox, and WebKit. [Selection read decision](../adr/0047-read-chart-selections-in-bounded-windows.md)

## Complete spreadsheet pastes

The v0.1.45 spreadsheet committed two rows when a Worker returned a short reply to a three-row paste. Copying a single-column selection also lost a final empty row. Paste and fill now reject incomplete reads before making patches. Clipboard TSV preserves empty records and rejects text after a closing quote.

The browser scenarios reproduce the partial-commit regression with both Workers and confirm that the next paste and undo still work. They also copy an empty final row and verify the text-parse error through the grid. The related 39 checks passed across Chromium, Firefox, and WebKit. [Paste decision](../adr/0048-keep-spreadsheet-pastes-complete.md)

## Schema-driven clipboard values

The packed v0.1.46 ProGrid wrote pasted numbers as strings into blank money cells, stored option labels in place of option values, and skipped custom value types when parsing the clipboard. Paste now uses the target column's parser and validates the resulting scalar patches before committing.

Three packed-host regressions verify numeric and option types, open date ranges and UTC timestamps, and a registered parser. Invalid fields leave the batch and undo history intact. The related 24 browser checks passed across Chromium, Firefox and WebKit. [Clipboard value decision](../adr/0049-apply-column-schema-to-clipboard-values.md)

## Flat server windows

The packed v0.1.47 host displayed the second account in the first position after a short server block. A selectable ProGrid also kept fetching an abandoned viewport after a jump to the last row. The shared cache now rejects malformed blocks before publishing totals, and flat sources return complete windows. Viewport cancellation releases unused blocks while allowing overlapping readers to finish.

Four focused unit cases cover malformed blocks, source bounds, changed totals, and shared cancellation. They passed with Node and Bun 1.4.4. The React 17–19 packaged matrix and 48 related Chromium, Firefox and WebKit checks passed, including retrying only the failed block and loading the final account after cancellation. [Flat server window decision](../adr/0050-keep-flat-server-windows-complete-and-cancellable.md)

## Dense integer sorting in WASM

The native engine uses stable counting sort for dense signed-integer ranges. The counting buffers are bounded by the number of requested rows. Sparse values and fractional edits use the radix path. Rust tests and the shared engine contract verify ties, both sort directions, filtered subsets and edits that change the numeric representation.

On Apple M5 Pro with Chromium 159, the same packed React 17 fixture alternated the v0.1.48 and updated WASM binaries across ten measured runs after warm-up. At five million rows, first-sort p95 decreased from 799.9 to 140.3 ms and resident descending p95 from 248.2 to 82.0 ms. Filter and sort stayed near 48 ms. [Raw samples and method](../benchmarks/dense-integer-sort.json)

## Virtual source exports

The v0.1.49 packed host produced header-only CSV and XLSX files from a populated virtual source. Pro now uses the source and visible column order captured at the export click. Its shared export reader validates each window before handing rows to either writer. A short read fails the export, and cancelling a blocked read releases the toolbar for the next attempt.

Three packed-host scenarios verify CSV and workbook contents beyond the mounted rows, stable exports across source and column changes, and retry after cancellation and short reads. The React 17–19 matrix and 48 related Chromium, Firefox and WebKit cases passed. [Export decision](../adr/0052-export-virtual-row-sources-in-windows.md)

In a Chromium 159 load check, each format read 500,000 synthetic rows from a packed React 17 / Arco view in 977 windows. Reading the downloaded files back confirmed every row in display order.

## Complete and cancellable selection reads

The packed v0.1.50 status bar displayed a count of 11,999 for a 12,000-row selection after the source returned a short block. Superseded summaries, clipboard copies, and chart actions also left the source's pending request active. The status bar now shares the validated selection reader, and each operation supplies its abort signal to the row source.

Six cases reproduce the short summary and missing cancellation signals against v0.1.50. The candidate passed 60 related Chromium, Firefox and WebKit checks, including the existing 14-million-cell Worker summaries and bounded 500,000-row copies and charts. [Selection read decision](../adr/0053-validate-and-cancel-spreadsheet-selection-reads.md)

## Bounded bulk spreadsheet edits

The packed v0.1.51 host rejected an 8,200-row paste against a source that caps each read at 4,096 rows. Paste and fill now read one bounded window at a time and verify the full capture before preparing any patches. Each successful action commits once and can be undone in one step.

The packed React 17 host verifies the large paste, a short middle window with no writes or validation calls, and a drag fill of 8,200 cells after the original row leaves the viewport. The React 17–19 matrix and 72 related Chromium, Firefox and WebKit checks passed. [Bulk edit decision](../adr/0054-capture-bulk-edits-in-bounded-windows.md)

## Versioned compute views

Replacing a sort during an 8,200-row paste on v0.1.52 redirected the final window to row IDs from the new order. Compute sources now pin the view definition as well as the data revision. A reordered view rejects the pending edit before any patches reach the engine. The recovering Worker preserves live view references through replay, and the viewport drops superseded reads during an edit refresh.

Two unit cases cover view replacement, dataset reset and recovery. Packed regressions verify that a mid-read sort leaves both Worker datasets intact and that a stale viewport during undo stays quiet. The related suite passed 81 checks across Chromium, Firefox and WebKit. Bun 1.4.4 ran all nine browser combinations of the three new scenarios. [View version decision](../adr/0055-pin-computed-reads-to-their-view-definition.md)

## Behavioral parity program

The project now tracks the commercial grid reference (AG Grid 37.0.0) as its functional ceiling. [ADR 0056](../adr/0056-behavioral-contract-parity-boundaries.md) fixes the evidence layers and hard boundaries: contracts from published docs, npm declarations and evaluation-mode runtime observation; independent MIT implementation; no license machinery; wire and file-format conformance assertions, superiority assertions for performance and coverage. [ADR 0057](../adr/0057-gridoptions-gridapi-compatibility-facade.md) adds a dedicated compatibility facade package and a coverage ledger targeting at least 98% of the 491 reference options and 272 API methods, with every gap justified.

The [gap audit](../GAP-AUDIT.md) maps all 44 reference enterprise modules and the community surface to OpenGrid evidence and ranks the backlog into six new milestones, M6 through M11, in [MILESTONES.yaml](MILESTONES.yaml) and [ROADMAP.md](../ROADMAP.md). M6 delivers the census, ledger, differential harness and the first conformance gates; later milestones close interaction, analytics, row-model, document and exceedance gaps in that order.

## Compatibility census and facade skeleton

The parity census (`scripts/parity/census.mjs`) reads the reference npm type declarations and enumerates all 491 `GridOptions`/column-definition surfaces and all 272 `GridApi` methods. Triage lives in versioned JSON inputs under `scripts/parity/ledger/`, including frozen per-interface baselines; `ledger.mjs` renders the human-readable [options](../parity/options-ledger.md) and [API](../parity/api-ledger.md) ledgers, where every surface is tagged active, mapped-pending with a target milestone, or excluded with a reason, and bidirectionally cross-checks the shipped runtime manifest (`packages/compat/src/manifest.generated.ts`, regenerated via `pnpm parity:manifest`) so code and ledger cannot silently drift. M6 activates the first facade slice — eight runtime grid options (`columnDefs`, `rowData`, `rowHeight`, `getRowId`, `getRowHeight` (with full `api`/`context` params), pinned rows and `context`), eight `ColDef` and two `ColGroupDef` keys, and seven API methods (`destroy`, `ensureIndexVisible`, `getGridId`, `isDestroyed` plus the `addEventListener`/`removeEventListener`/`dispatchEvent` event contract) — in the new `@opengrid-ui/compat` package. The `createGrid(element, options)` container is recorded as a separate `createGrid-parameter` ledger row and deliberately kept out of the runtime option set, so a caller-supplied `gridOptions` key still raises a diagnostic. The facade ships a default React 18/19 entry with a synchronous mount path and a mount-agnostic `@opengrid-ui/compat/react17` subpath (with a generated TS 4.9 node10-resolution shim whose import graph is asserted in the dist smoke), both exercised by `fixtures/compat.tsx` across the three packed matrix hosts under strict type checks. The remaining 482 options and 265 methods carry dated milestone owners instead of silently missing.

## Differential conformance harness

`tests/conformance` now runs the same fixtures against two grids: framework-free reference pages driven by the official, unmodified AG Grid 37.0.0 UMD builds (vendored only under the gitignored fixture tree with a SHA-256 manifest) and the OpenGrid Vite/React 19 app. A shared framework-free dataset feeds both sides, and the mock row server (`scripts/conformance/server.mjs`) logs every SSRM request per session so wire sequences can be compared byte-for-byte. The server is hardened for unattended use: byte-accumulated request body caps whose 413 response flushes before the socket closes, per-session and total session limits enforced inside a synchronous critical section (concurrent same-session posts share one array with contiguous seq and a DELETE cannot be resurrected by an in-flight post), realpath-checked static file roots that reject symlink escapes, and a direct-invoke guard, all covered by a dedicated unit test file. The Playwright side drains in-flight prefetch blocks through a quiet-window helper before phase boundaries, so sort-phase assertions can never see stale unsorted requests. The reference pages use the v37 Theming API and the current `serverSideDatasource` / `params.success({ rowData, rowCount })` contract; no license or watermark machinery exists anywhere in the harness.

Eight differential gates pass under Playwright:

- CSV export is byte-identical to the reference `getDataAsCsv` output on the shared fixture (now including tabs, semicolons, padded spaces, formula prefixes, a lone carriage return and an undefined field), with a hand-written RFC 4180 parser additionally asserting record/column counts and verbatim raw-value round-trips. The Pro toolbar gained explicit `quoteAllFields` and `formulaGuard` format options (re-exported as `CsvFormatOptions`) so the default OpenGrid dialect stays minimal-quoting while conformance runs can request the reference quoting profile.
- Interior arrow-key navigation produces identical focus traces on both grids over a ten-key path.
- Plain Home/End, Ctrl/Cmd+Home/End and boundary clamping are characterized per documented dialect rather than forced equal: the reference jumps grid corners on plain Home/End, leaves the Ctrl modifiers unbound, and moves DOM focus to the header cell on ArrowUp at the top edge while keeping the row-0 cell as the active cell (a header round-trip, not a swallowed key — ArrowDown returns to row 0 and a second ArrowDown moves to row 1); OpenGrid keeps spreadsheet-style row-relative Home/End, binds Ctrl corners, and clamps logically without leaving the grid.
- PageDown/PageUp retain the active column and move the focus row within grid bounds on both grids, with the measured fixed-viewport stride asserted exactly (row 1 → 7 → 1, column preserved).
- The SSRM gate proves identical initial-block request bodies (`0:100`, empty group keys, empty row-group/value columns, empty filter model and sort model), block alignment and span invariants on every request, server-stamped sequence ordering, rejection of duplicate ranges, coverage of the final `900:1000` block after a jump to bottom on both grids, and identical leading-edge sorted requests (`region:asc`) with block invariants on every sorted fetch. Prefetch breadth differs by design — the reference fetches one block on demand while OpenGrid prefetches neighbouring blocks — so the contract asserts request shape and ordered common-prefix equality, not request counts.

The gate is wired as `pnpm verify:m6` through `scripts/verify/conformance.mjs`, which rebuilds the reference pages, runs the differential suite and records the JSON report under `artifacts/verification/`.

## M6 closure after ten adversarial review rounds

The milestone exited with ten consecutive AGY review rounds (`artifacts/reviews/m6/round-1` through `round-10`, each with a matching fixes ledger). The capstone round returned `APPROVE — M6 可收官` with no blocker or major findings; its three remaining minors and one mount-hardening observation were fixed anyway before closure, so the round-10 delta is fully covered by regression tests rather than deferred. The final hardening changed the column-definition cycle guard from a whole-tree visited set into an ancestor stack (`try/finally` pop in both `columns.ts` and `normalize.ts`), so genuine ancestor cycles still fail with the same wrapped error on the assertion gate and the render path while legitimate same-root diamond DAGs (a leaf or subtree shared by sibling branches) render normally; bounded the Proxy `PENDING_HANDLERS` cache to the 272 ledger-known methods so dynamic property probes can no longer grow a module-level map; closed the `--min-coverage` empty-string/whitespace/multi-equals coercion holes in the ledger CLI plus unknown-flag rejection; and made mount cleanup symmetric and non-masking — an `unmount` failure can no longer overwrite the original render error on either the React 18/19 `createRoot` path or the React 17 legacy path.

The closing verification run is green end to end: 12/12 `verify:m6` checks, 44 unit-test files with 291 tests, 138 Playwright cases, 8/8 differential gates with vendor provenance pinned to AG Grid 37.0.0 (community 55 files / enterprise 41, SHA-256 manifest), and three isolated npm-pack hosts across TypeScript 4.9.5 and 5.9.3. The frozen census still reconciles at 1,034 ledger rows (491 `GridOptions` surfaces, 272 `GridApi` methods, 163 `ColDef`, 29 `ColGroupDef`, 27 `GridState`, 52 `IRowNode`) with zero drift; 26 rows are active and every other gap carries a milestone owner and a reason. Two non-blocking observations stay explicitly tracked for later milestones: the localhost-only conformance server's 404 body echoes a host absolute path, and two hidden fixture asymmetries (the keyboard spreadsheet-edit callback and the SSRM dataset/sortable-column hardcoding) must be aligned when M7–M9 add editing and multi-column-sort gates. M6 is closed; M7 opens with the find service and nine further interaction-parity tasks, each scheduled for its own ten-round review loop.
