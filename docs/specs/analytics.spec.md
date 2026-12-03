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

`createPivotSession(rows, value)` exposes the same background execution to non-React callers. Call `run(layout)` to compute the latest layout and `dispose()` to release the Worker. A newer layout supersedes a pending request.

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
