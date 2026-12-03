# OpenGrid architecture

OpenGrid is a client-side React toolkit for CRUD pages, large datasets, and spreadsheet editing. It is independently maintained and MIT licensed.

| Layer | Ownership |
| --- | --- |
| Arco and AntD adapters | Host tokens, scoped overlays and locale, migration converters |
| Pro | Column schema, form and tabs, query store, column preferences, toolbar, and paged selection |
| Core | TanStack column model, React external-store bridge, DOM viewport, and spreadsheet interactions |
| Compute and optional plugins | JavaScript worker, Rust WebAssembly, pivot, Excel, and charts |

The data plane accepts a columnar dataset, materializes sorted or filtered views, returns only the requested viewport, and applies versioned edit transactions. A dataset epoch and query generation help callers discard late responses. Paged CRUD renders supplied rows directly. Its query state has one commit point with cancellation, stale response rejection, URL synchronization and separate tab counts.

React 17 and TypeScript 4 are supported targets alongside React 18 and 19. All packages are tested from packed artifacts in isolated applications. Core emits scoped styles. Adapters map host visual tokens into each instance and attach overlays within the instance.

The [milestones](ROADMAP.md) define observable launch criteria. [Package contracts](specs/) and [decision records](adr/) define behavior and document changes.

The first virtualizer uses an eight-million-pixel physical scroll track and arithmetic row coordinates. It measures its live viewport and keeps an overscanned window plus a prefetched worker chunk. The reference benchmark runs Chromium against the production build and records ingestion, paint, sort, scroll traces and heap measurements separately.

Pro's committed query is distinct from form drafts and asynchronously restored column preferences. One query slot tracks active requests by normalized key, aborts superseded work and checks each generation. A separate slot handles category counts. Export consumers receive the query corresponding to the last accepted batch of rows. Migration converters preserve native field paths and emit diagnostics for callbacks with different semantics.

Spreadsheet mode adds a coordinate selection model and an on-demand cell editor. The edit interface accepts an authoritative transaction ACK and inverse patches. A recovering Worker client replays confirmed batches against the retained dataset, rebuilds active views and then resumes queued work.

Enterprise features are explicit imports. Core supports pinned rows, dynamic heights, local cell spans, row drag, trees and nested details. The pivot plugin owns grouping, aggregation, filters and server-side blocks. The Excel plugin owns streamed file IO. Chart rendering and a chart adapter contract live separately. The Rust worker shares the JS transaction and viewport contract while providing native numeric sorting, filters and aggregates.
