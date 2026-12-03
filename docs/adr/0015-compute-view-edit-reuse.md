# Reuse compute view order after display edits

The spreadsheet requests the current view after each acknowledged edit. Rebuilding its order for every request made a display-only edit sort the entire dataset again.

Keep the order index for each installed view. A repeated definition refreshes a dirty index only when an edited column participates in that view's sort or filters. Preserve the revision check on window requests. Copy installed definitions so cached dependencies also govern the deferred computation.

Use one reusable dense buffer for JavaScript sorting after edits to a typed numeric column. The column store applies subsequent numeric edits to that buffer and keeps the base data available for reset and recovery. The mixed-value comparator still handles text and null edits in typed columns.

Unit tests inspect sort and filter invocations across display edits and dependency edits. The browser suite submits columnar patches on both Worker backends and drops a WASM acknowledgement after the edit executes. It verifies the new dataset epoch, transaction ID reuse, and undo and redo revisions.
