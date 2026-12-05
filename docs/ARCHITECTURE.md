# OpenGrid architecture

OpenGrid is a client-side React toolkit for CRUD pages, large datasets, and spreadsheet editing. It is independently maintained and MIT licensed.

| Layer | Ownership |
| --- | --- |
| Arco and AntD adapters | Host tokens, scoped overlays and locale, migration converters |
| Pro | Column schema, form and tabs, query store, column preferences, toolbar, and row selection |
| Core | TanStack column model, React external-store bridge, DOM viewport, and spreadsheet interactions |
| Compute and optional plugins | JavaScript worker, Rust WebAssembly, pivot, Excel, and charts |

The data plane accepts a columnar dataset, materializes sorted or filtered views, returns only the requested viewport, and applies versioned edit transactions. A dataset epoch and query generation help callers discard late responses. Paged CRUD renders supplied rows directly. Its query state has one commit point with cancellation, stale response rejection, URL synchronization and separate tab counts.

Server-side viewports release obsolete reads through a source signal. The shared block cache validates result lengths before publishing totals, retains blocks with active readers, and discards late replies after cancellation. The flat adapter exposes only complete dense windows. [Server-side row model](specs/ssrm.spec.md)

Pro applies row selection by stable keys across pages. A paged selection action checks the query associated with the displayed rows. A virtual selection action uses Core's report of loaded viewport row IDs and updates just the header when scrolling changes that scope. [Row selection contract](specs/pro-crud.spec.md#row-selection)

Pro captures an unpaged row source and its visible column projection before export. CSV and Excel consume the same validated row windows and share the cancellation lifecycle. A host can supply an independent versioned Excel reader for the full query. [Export contract](specs/pro-crud.spec.md#column-order-and-exports)

React 17 and TypeScript 4 are supported targets alongside React 18 and 19. All packages are tested from packed artifacts in isolated applications. The [compatibility matrix](specs/compat-matrix.spec.md) checks published declarations with legacy Node, Node16, NodeNext, and Bundler resolution as supported by each compiler. Core emits scoped styles. Adapters map host visual tokens into each instance and attach overlays within the instance. When a React 17 Ant Design host enables CSS variables, an explicit light or dark grid theme gets a stable key for that mounted instance.

The [milestones](ROADMAP.md) define observable launch criteria. [Package contracts](specs/) and [decision records](adr/) define behavior and document changes.

Pro assigns each column preference profile its own restore and edit state. Saves are ordered by storage adapter and key so revisiting a profile reads its committed settings. [Preference contract](specs/pro-crud.spec.md#column-preference-profiles)

One Changesets fixed group covers all nine public packages. The shared version drives the versioned installation links and the published tarballs. CI checks those links before a release can be packed. [Publishing procedure](releasing.md)

The Excel plugin yields imported rows from byte streams and checks cancellation across reads and buffered rows. Its documentation example owns one import at a time and commits a preview when that import completes. [Import contract](specs/excel.spec.md#streaming-import)

The first virtualizer uses an eight-million-pixel physical scroll track and arithmetic row coordinates. It measures its live viewport and keeps an overscanned window plus a prefetched worker chunk. The reference benchmark runs one engine at a time in Chromium against the production build. The 500,000-row scroll gate captures the sampled renderer JavaScript heap peak in the same trace window as the frame measurements. The public comparison starts both engines on identical datasets and displays each panel's ingestion, paint and sort timings while the two engines share the browser.

Spreadsheet keyboard navigation reveals the target row within the visible body. Core computes the nearest logical offset from the row's bounds and projects it onto the physical track, accounting for sticky headers and pinned rows.

Spreadsheet focus uses the current selection, the last selected position, or the first mounted cell in the visible window. Focus entry can remount a virtualized cell on both axes. Active descendant IDs refer to mounted cells, and pointer focus follows the cell being clicked.

Keyboard shortcuts for selecting an entire sheet, row or column preserve the active cell independently of the range endpoints. The focus owner associates the retained cell with the accepted range by its coordinates, including for host-controlled selections.

Clipboard copy captures the selected ranges and reads them in bounded windows. Each completed window is encoded as TSV; the browser consumes the text as a single clipboard item. A promised payload lets the clipboard write start during the original user gesture.

Spreadsheet paste and fill read bounded windows from the captured data view. Built-in sources carry both the data revision and the view definition version. They verify the full range before preparing patches and submit the result as one undoable transaction. The TSV encoder quotes empty single-cell records so a terminal empty row survives the clipboard round trip.

Spreadsheet menu actions use the same window reader to assemble complete scalar snapshots for charts and other consumers. Each action captures a data view. Replacing the view or starting a newer action prevents a late read from publishing the earlier snapshot.

The starting cell owns pointer capture until a selection or fill drag begins. The grid then takes capture. Edge scrolling computes the logical endpoint from the same geometry that renders fixed and variable rows, scaled tracks, and pinned columns. A drag can cross windows without the original cell staying mounted.

For master/detail layouts, the virtualizer retains visual row positions. The spreadsheet indexes the expanded detail positions to move between data rows and to apply clipboard and fill operations in data order.

Core's opt-in column reordering applies sibling preferences to the definitions passed to TanStack. A pointer drag resolves the destination against logical column boxes and holds capture on the header while center columns virtualize. The same sibling rules serve keyboard moves and successive grip activation.

Row reorder shares pointer capture and body-edge scrolling with spreadsheet gestures. Its destination follows logical row geometry, including scaled tracks and variable heights. The host receives a move between row IDs and visual positions through `onRowMove`.

The horizontal virtualizer stores column offsets and pin boundaries with the layout. A binary search locates the first visible center column. The mounted leaves identify the grouped headers using a per-pane ancestry index, so horizontal scroll work follows the visible columns, pinned columns and header depth.

Local [merged cells](specs/core-engine.spec.md#merged-cells) use a rectangle index over logical rows and columns. The viewport mounts each intersecting merge once, preserves the anchor used for accessibility and edits, and clips its paint to the scaled track beneath pinned columns.

Pro's committed query is distinct from form drafts and asynchronously restored column preferences. An opt-in saved query read waits up to its configured deadline. The first commit combines the resulting fields with the current URL and controlled props, replaces the history entry, and starts rows and category counts. A single query slot tracks active requests by normalized key, aborts superseded work and checks each generation. A separate slot handles category counts. A pending query intent can receive controlled acknowledgements across renders. The controller keeps its staged fields out of the accepted query until they are all confirmed. Export consumers receive the query corresponding to the last accepted batch of rows. For full-query Excel export, Pro opens a host-provided revision and passes ordered, validated blocks to the workbook handler. The Excel plugin owns file encoding. Migration converters preserve native field paths and emit diagnostics for callbacks with different semantics.

Category tabs track keyboard focus within each visible list. The committed query supplies the selected path and labels the shared grid panel. Host changes to the query view and a Pro-owned page reset use a single query commit.

Each URL-synchronized grid tracks its own decoded query in browser history. Only navigation that changes that query enters the controller's replay path, preserving pending input in other grids on the page.

The query form and the header filter dialog share schema inputs. Header filter edits stay local until an explicit column change. The accepted column value is copied into the query form while its other drafts are preserved. The header dialog mounts in the owning theme container.

Pro feeds Core header moves into the same column preference as the toolbar. It reconciles the visible heading tree with the schema's hidden leaves and uses the current visible pin panes for export order.

For large local Pro queries, the browser Worker caches sort and filter columns and returns a page of original row positions. Core's compute protocol serves applications that supply full columnar datasets and edit transactions. Both paths avoid feeding the complete row model through TanStack.

When an application supplies [host-owned pages](specs/pro-crud.spec.md#host-owned-pages), Pro keeps the same query intent handling and renders the page supplied by the host. The host controls page loading, retry and the authoritative result metadata.

Spreadsheet mode adds a coordinate selection model and an on-demand cell editor. Core sends scalar values through validation and the edit interface, which accepts an authoritative transaction ACK and inverse patches. Pro selects editors, clipboard parsers and edit permissions through the same column schema used for display, search and filters. A recovering Worker client captures submitted inputs, replays confirmed batches against its owned dataset checkpoint, rebuilds active views and then resumes queued work.

The [compute protocol](specs/wasm-protocol.spec.md) reuses the row order when a view's definition and dependencies remain current. Spreadsheet actions bridge to one edit transaction, and recovery retries an interrupted edit with its original transaction ID.

[Selection summaries](specs/core-engine.spec.md#selection-summaries) run against Worker views when the spreadsheet uses raw source values. Sheets with custom value projections use the same cancellable and validated windows as copy and chart actions. Both summary paths pass the selection lifetime to the source.

Enterprise features are explicit imports. Core supports pinned rows, dynamic heights, local cell spans, row drag, trees and nested details. Each nested grid handles its own spreadsheet input. The pivot plugin owns grouping, aggregation, filters and server-side blocks. The Excel plugin indexes the ZIP directory and streams worksheet parts in workbook tab order. Its writer flushes compressed batches against sink backpressure and observes cancellation while waiting on rows or writes. The Charts plugin renders inline sparklines and conditional formats and maps a Core spreadsheet selection to a chart adapter's series and categories. The Rust worker shares the JS transaction and viewport contract while providing native numeric sorting, filters and aggregates.

The native sorter selects stable counting sort for dense signed integer ranges and stable radix sort for other numeric values. Both use the current projected rows and edit overlay. [Compute protocol](specs/wasm-protocol.spec.md)

The [server-side tree](specs/ssrm.spec.md) keeps a sparse list of spans for the expanded hierarchy. Core reads the requested window through its tree source capability and renders loaded siblings while child blocks resolve. New windows release abandoned requests and reuse in-flight blocks where both windows overlap.

[Pivot and formula sessions](specs/analytics.spec.md) use dedicated Workers when their workflows become active. Large pivot views batch numeric reducers through a lazily loaded Rust kernel. JavaScript retains the layout and source-order semantics, the Worker reuses projected columns, and the host applies custom reducers. Formula sessions keep the dependency graph off the main thread, resume formulas as their references resolve, and use acknowledged raw values for recovery.

The pivot session applies filters against its cached projections before aggregation. Sidebar filter drafts stay in the UI until the host applies them. Report-column visibility and order change the rendered columns without a pivot computation.
