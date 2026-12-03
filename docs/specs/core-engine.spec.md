# Core engine contract

The viewport uses half-open row ranges and explicit column IDs. The DOM cell budget follows the current viewport, visible pinned columns, and overscan. TanStack owns column compilation, grouped headers, widths, pinning, and ordering. The row hot path reads direct row arrays for small datasets and compute windows for large datasets.

Scaled scrolling maps the physical scroll bounds to the full logical row range. It preserves the first and last reachable rows. All index probes use zero-based coordinates. ARIA indices are one-based and include header rows.

An edit transaction checks its base revision and schema version before it writes any cell. An ACK includes inverse cell patches. Undo and redo submit new transactions against the current revision.

Spreadsheet context menu actions can call `context.readSelection()` to read the selected rectangle containing the clicked cell. The snapshot includes its bounds, column IDs in display order, and scalar cell values. Core reads the active row source so offscreen rows and authoritative edits are included. The Charts plugin uses this contract to generate chart data without coupling Core to a chart library.
