# Compute protocol v1

`EngineEnvelope` identifies protocol version, dataset epoch, monotonically increasing revision, request ID, and optional generation. Reads request a view and half-open row window. Engine resets advance the epoch. A late previous-epoch message cannot mutate the current projection.

`EditBatch` carries a transaction ID, base revision and schema version. Cell edits and columnar patches resolve stable row IDs to slots before any mutation. The engine validates the full batch before application, caches the ACK for replay, and assigns one new revision. View dependencies determine whether an edit invalidates sort or filter order.

Rust, WebAssembly and JavaScript share acceptance cases. The Rust path uses owned transferable buffers across workers. Recovery replays confirmed edits after restoring an authoritative snapshot. Remote persistence is confirmed by the host server.

The v1 expression subset and typed errors are recorded in [ADR 0005](../adr/0005-optional-enterprise-engines.md). JavaScript and Rust/WASM run the same contract cases with stable ordering, filtered windows, transaction replay, resets and revision conflicts. Numeric columns stay in WASM memory across repeated sorts. Column edits update the native numeric data before sorting or filtering, while mixed data uses the JavaScript comparator.

The numeric aggregation kernel accepts one column and one group index per row. It returns finite-value counts, sums and extrema for each group. [Pivot sessions](analytics.spec.md#native-numeric-aggregation) reuse that group table to construct the report while preserving record counts and sparse intersections.
