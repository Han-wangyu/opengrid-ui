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

## Next tasks

- M4 starts with WASM sorting and formulas, followed by enterprise row models, pivot, Excel and charts.
- npm publishing requires access to the `@opengrid-ui` scope. The M5 pilot requires an authorized React 17 and Arco list page.
