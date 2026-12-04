# Roadmap

| Milestone | Deliverables | Exit criteria |
| --- | --- | --- |
| M0 | Workspace, published contracts, fixtures, structured verification | React 17/TS4, 18 and 19 packed hosts typecheck, build and run |
| M1 | Two-dimensional virtual grid, pinned columns, grouped headers, resizing, reordering, worker sorting, native themes, benchmark | 500,000 rows reach the final row and meet agreed paint, scroll, sort and size budgets. Column moves work across the virtual window, and four theme snapshots and dual-locale isolation pass |
| M2 | Pro schema, value types, tabs, forms, toolbar, persistence, URL, selection, migration adapters | Migrated Arco and AntD examples pass request-race, StrictMode, history and persistence cases |
| M3 | Range selection, fill handle, TSV, keyboard, editing, undo/redo, aggregates, context menu | Cross-window edit and undo after worker recovery pass on 500,000 rows. IME editing passes in browser |
| M4 | Grouping, pivot, SSRM with inline expansion, filters, detail, dynamic rows, merging, row drag, tree, Excel, charts, Rust/WASM formulas | Shared engine contract passes in both engines. WASM sort and size budgets pass. The server tree reaches the end of a large group with bounded block reads |
| M5 | Bilingual documentation, sandbox, benchmark, agent skill, published packages and React 17 adoption pilot | All verification layers pass. Docs and npm packages are reachable. The pilot passes on the agreed real list page |

The two first-release scenarios are a production-style Pro migration and a 500,000-row virtual grid. Performance claims require a recorded Chromium run and reference machine.

## First delivery

The nine packages are available from npm and as versioned GitHub release tarballs. The M5 gate checks the deployed documentation and both distribution channels. An internal rollout remains pending. See the [status board](progress/STATUS.md) and [publishing workflow](releasing.md).
