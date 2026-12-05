# Compute protocol v1

`EngineEnvelope` identifies protocol version, dataset epoch, monotonically increasing revision, request ID, and optional generation. Reads request a view and half-open row window. Engine resets advance the epoch. A late previous-epoch message cannot mutate the current projection.

`EditBatch` carries a transaction ID, base revision and schema version. Cell edits and columnar patches resolve stable row IDs to slots before any mutation. The engine validates the full batch before application, caches the ACK for replay, and assigns one new revision. View dependencies determine whether an edit invalidates sort or filter order.

Request an existing view ID with the same sort and filter definition to get its current revision and length. A display-only edit preserves the computed row order. An edit to a dependency marks the view dirty and the next view or window request rebuilds it once. View definitions are captured when installed, so changing a caller's arrays takes effect only after its next view request.

`summarize` is an optional read operation. Send a view ID, revision, and ordered half-open row ranges with their column IDs. The built-in Workers scan the current sorted and filtered order, account for cell edits, and return Count, Sum, Average, Min, and Max without transferring viewport rows. They use the same scalar rules for mixed values and finite numbers.

Rust, WebAssembly and JavaScript share acceptance cases. The Rust path uses owned transferable buffers across workers. Recovery replays confirmed edits after restoring an authoritative snapshot. Remote persistence is confirmed by the host server.

If the Worker transport fails after an edit was applied but before its ACK reaches the caller, the recovering client replays the confirmed log and resubmits the interrupted transaction with the same ID. The spreadsheet receives one ACK and can undo the whole batch.

`createRecoveringWorkerEngine` captures command inputs when the caller submits them. It keeps an owned copy of the last accepted dataset and the accepted view definitions and edit batches. Applications can reuse their typed arrays, row IDs and command parameters after calling the engine. The one dataset copy on reset supplies the restart checkpoint. A window read uses the range and columns supplied at submission even if earlier commands are still queued.

The v1 expression subset and typed errors are recorded in [ADR 0005](../adr/0005-optional-enterprise-engines.md). JavaScript and Rust/WASM run the same contract cases with stable ordering, filtered windows, transaction replay, resets and revision conflicts. Numeric columns stay in WASM memory across repeated sorts. Column edits update the native numeric data before sorting or filtering, while mixed data uses the JavaScript comparator.

Native sorting uses counting sort when the requested values are signed 32-bit integers and their inclusive range fits within the requested row count. The general radix path skips byte positions shared by all encoded keys. Both paths keep equal values in input order, including signed zeros. Radix also keeps the order of NaNs. `pnpm verify:scale` measures ascending sort, combined filtering and sorting, and descending sort over 500,000 and 5,000,000 rows. The packed browser tests check counts and viewport windows at both ends of the five-million-row dataset.

The numeric aggregation kernel accepts one column and one group index per row. It returns finite-value counts, sums and extrema for each group. [Pivot sessions](analytics.spec.md#native-numeric-aggregation) reuse that group table to construct the report while preserving record counts and sparse intersections.
