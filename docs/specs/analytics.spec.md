# Background pivot and formula sessions

## Pivot

`usePivot` starts a Worker when a pivot view computes its first report and releases it when the view unmounts. The hook returns the last complete report, its pending state, and any error from the current layout.

```tsx
import { usePivot } from '@opengrid-ui/plugin-pivot';

const { report, pending, error } = usePivot(rows, {
  rowFields: ['region'],
  columnFields: ['quarter'],
  measures: [{ columnId: 'revenue', aggregate: 'sum' }],
});
```

The default accessor reads scalar properties. Pass a stable `value(row, columnId)` for nested or derived values and replace the rows snapshot when your data changes. The Worker receives the required columns, reuses them when the layout changes, and returns complete reports. For custom aggregates, it supplies each bucket's values to the host callback in source order. Keep custom aggregate callbacks stable across renders.

Pass a `filter` expression to apply typed conditions and nested AND/OR groups before aggregation. The Worker projects the referenced fields on demand. Later filter applications reuse their columns and retain the original row order for source-order reducers. Inline `pivot` and `groupRows` also accept the expression.

`createPivotSession(rows, value)` exposes the same background execution to non-React callers. Call `run(layout)` to compute the latest layout and `dispose()` to release the Worker. A newer layout supersedes a pending request.

### Native numeric aggregation

With at least 50,000 rows and a numeric reducer, the pivot Worker loads its bundled WebAssembly kernel on demand. The kernel computes `sum`, `avg`, `min` and `max` from shared group indices and reuses numeric columns across layouts. Outcomes for sparse intersections, non-finite inputs, record counts, source-order reducers and custom reducers follow the JavaScript pivot contract.

Inspect `backend` on the hook or session after a report completes. Smaller inputs and sessions with unavailable WebAssembly use the JavaScript Worker. Pass `acceleration: 'js'` to choose that backend explicitly. The pivot tarball includes its own copy of the numeric kernel.

Run `OPENGRID_BENCH_RUNS=5 pnpm verify:pivot` to compare the two backends at 500,000 and 5,000,000 rows in a packed React 17 host. The check compares whole reports and records first-report and transposition samples.

### Pivot sidebar

Import `@opengrid-ui/plugin-pivot/styles.css` for the styled, collapsible panel. Use `fields`, `value` and `onChange` for the controlled pivot layout. Add fields by drag or with the selectors. Reorder fields and measures with drag or the Move up and Move down buttons. Arrow keys, Home and End navigate the sidebar tabs.

Pass `columnSettings={{ fields: reportColumns, value: columnState, onChange: setColumnState }}` to expose the Columns tab. Its state stores the order and hidden IDs. Render `visiblePivotColumns(reportColumns, columnState)` in the grid. New columns follow previously ordered columns in the order supplied by the report.

Pass `filters={{ value: filter, onChange: setFilter, setOptions }}` to expose Filters, and forward the applied `filter` to `usePivot`. Edits stay in the tab until Apply filters. Clear filters clears the draft and applied expression. Supply `setOptions` keyed by field ID to offer typed checkboxes for One of. Applications can use `uniqueValues` to collect values and counts from local data.

## Formulas

`createFormulaSession` provides asynchronous `get`, `raw`, and `apply` commands. `apply` returns the recalculated cells. Formula errors retain their `FormulaError` type and spreadsheet code across the Worker boundary.

```ts
import { createFormulaSession } from '@opengrid-ui/engine-wasm';

const sheet = createFormulaSession({ A1: 230, A2: 450, B1: '=SUM(A1:A2)' });
try {
  const changed = await sheet.apply({ A1: 100 });
  const total = changed.get('B1');
} finally {
  sheet.dispose();
}
```

The session initializes its dependency graph on the first command and processes edits in call order. If the Worker transport fails, the session restores its initial values and acknowledged edits, then completes the interrupted command in process. The synchronous `createFormulaSheet` and `pivot` APIs also remain available for in-process calls.

The sheet supports single-sheet A1 references, rectangular ranges, arithmetic, comparisons, concatenation and the functions `SUM`, `AVG` / `AVERAGE`, `MIN`, `MAX`, `COUNT`, `IF`, `ROUND`, `CONCAT` and exact-match `VLOOKUP`. References are case-insensitive. `IF` evaluates its selected branch, and reading a cell that is already being evaluated returns `#CYCLE!`.

Each batch invalidates the changed cells and their dependents. Formula evaluation resolves cell reads in dependency order without using the JavaScript call stack for links between cells. The packed React 17 Worker tests a reverse-ordered 20,000-cell chain, an input edit, and recovery when a conditional circular reference is removed. [Excel recalculation](https://learn.microsoft.com/en-us/office/client-developer/excel/excel-recalculation)
