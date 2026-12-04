# 0005. Enterprise plugins and optional WASM

The optional WASM package supplies sorting, numeric set filters and grouped numeric aggregation over typed buffers. The Rust sort is stable and preserves equal values, signed zeros and NaN semantics across both engines. The worker keeps the shared transaction protocol. The WASM bridge copies output across the memory boundary and keeps numeric columns allocated across requests. A separate MIT formula evaluator parses cell references, ranges and expressions, caches results and invalidates transitive dependents.

The expression subset covers arithmetic, comparisons, concatenation, SUM, AVG, AVERAGE, MIN, MAX, COUNT, IF, ROUND, CONCAT and exact VLOOKUP. Formula values carry typed errors. Cross-sheet references and approximate VLOOKUP are outside the v1 subset.

The pivot plugin accepts a server callback with a group path, half-open block range, field projections, sort and filter query, and AbortSignal. Responses supply contiguous rows and the total count. Query invalidation aborts cached work. The block model coalesces identical reads and evicts settled least-recently-used blocks.

The workbook plugin emits Open XML worksheets in a ZIP stream with styled headers, cell styles, widths, merges and multiple sheets. Its reader streams the archive twice to resolve shared strings and sheet names before yielding records. A revision-aware export helper freezes the read snapshot across blocks.

SpreadsheetML escaping runs before XML encoding on export and at each text node on import. This preserves spreadsheet text across XML normalization and keeps literal escape tokens when rich runs are combined. [Workbook text contract](../specs/excel.spec.md)

Merged cells use an index of logical rectangles with subtree bounds in both axes. The viewport queries only the mounted window and keeps placement and paint order apart from the anchor identity. Pinned cells stack above center merges. Keyboard movement uses the rectangle edges, and editing and accessibility use the original anchor. [Merged-cell contract](../specs/core-engine.spec.md#merged-cells)
