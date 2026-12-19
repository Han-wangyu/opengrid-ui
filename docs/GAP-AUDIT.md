# Gap audit against the commercial grid reference

Status: **living document**, updated each parity milestone. Last updated: 2026-12-17.

This audit measures OpenGrid against AG Grid 37.0.0, the market reference for enterprise data grids. The methodology and legal boundaries are fixed in [ADR 0056](adr/0056-behavioral-contract-parity-boundaries.md): contracts come from published documentation, npm-published `.d.ts` declarations and runtime observation of official evaluation-mode packages; every implementation in this repository is independent and MIT licensed.

## How to read the statuses

| Status | Meaning |
| --- | --- |
| `full` | The behavior exists in OpenGrid with a spec and browser/unit coverage; only name-shape or edge-option gaps may remain. |
| `partial` | The core workflow exists; named sub-features or options from the reference contract are missing. |
| `none` | No equivalent capability exists yet. |
| `different` | OpenGrid deliberately solves the problem with a different architecture (recorded, not necessarily a gap to close). |
| `excluded` | OpenGrid will not implement the option/API; the row carries a written reason. |

Coverage has two separately reported axes:

1. **Contract coverage** — the reference name is recognized in the compatibility layer ([ADR 0057](adr/0057-gridoptions-gridapi-compatibility-facade.md)), typed, and mapped either to a working behavior or to an explicit `excluded` reason.
2. **Behavior coverage** — the mapped behavior is implemented and exercised by a spec or differential gate.

Acceptance target: contract coverage ≥ 98% of the 491 `GridOptions` keys and 272 `GridApi` methods, every missing item carrying a reason; behavior coverage follows the milestone plan in [MILESTONES.yaml](progress/MILESTONES.yaml).

## Census method

The reference counts are regenerated from the official, unmodified npm type declarations, never from a source checkout:

```bash
# vendor packages are the published 37.0.0 tarballs
node scripts/parity/census.mjs --declarations <path-to>/ag-grid-community-37.0.0/dist/types
```

The census writes `artifacts/parity/census.json` with per-interface member counts (`GridOptions`, `GridApi`, `ColDef`, `ColGroupDef`, `GridState`, `IRowNode`) and the full key ledger. The reference point recorded by the upstream audit is 491 `GridOptions` keys and 272 `GridApi` methods; the generated census must reproduce those numbers before coverage percentages are quoted.

## Enterprise module mapping

The reference ships 44 exported enterprise module descriptors (the "54 modules" planning figure adds the internal shared descriptors and row-model service modules, which are covered in the rows below).

| # | Reference module | OpenGrid status | Evidence | Main gap |
| --- | --- | --- | --- | --- |
| 1 | AdvancedFilter | partial | `plugin-pivot/src/react/filters.tsx` (`FilterBuilder` AND/OR tree) | expression input with autocomplete, condition model restore, column eligibility rules |
| 2 | Aggregation | partial | `plugin-pivot/src/engine/aggregate.ts` | built-in funcs exist; custom `aggFunc` params, `getGroupRowAgg`, aggregate filtering, total rows |
| 3 | AiToolkit (structured schema) | none | — | `getStructuredSchema` JSON Schema export |
| 4 | BatchEdit | none | — | `startBatchEdit`/commit/cancel session and staged-value styling |
| 5 | CalculatedColumns | none | — | expression columns dialog, validation, state entries |
| 6 | CellSelection (range) | partial | `packages/core/src/engine/selection.ts`, `react/sheet-gesture.tsx` | multi-range, header highlight, overlap classes, `addCellRange` API |
| 7 | Clipboard | partial | `engine/tsv.ts`, `react/sheet-clipboard.ts` | headers copy, cut, processor callbacks, four transport flavors |
| 8 | ColumnHeaderEdit | none | — | in-place header rename, deferred apply mode |
| 9 | ColumnMenu | none | — | enterprise column menu, column chooser, menu tokens |
| 10 | ColumnsToolPanel | partial | `plugin-pivot/src/react/sidebar.tsx`, `pro/toolbar/column-settings.tsx` | panel instance API, sections, apply mode |
| 11 | ContextMenu | partial | `react/sheet-types.ts` menu items, `pro/react/action-menu.tsx` | default token list, async callbacks, `showContextMenu` API |
| 12 | DuplicateColumns | none | — | user-created duplicate columns and state |
| 13 | ExcelExport | full | `packages/plugin-excel/src/workbook/` | fine-grained params (`excelStyles`, protect sheet, header/footer, images) |
| 14 | FiltersToolPanel (+New) | none | — | filter tree panel, filter cards, handler-based new panel |
| 15 | Find | none | — | match highlighting, navigation, match counts, detail search |
| 16 | Formula | partial | `packages/engine-wasm/src/engine/evaluate.ts` | 8 of 19 built-in functions, `formulaDataSource`, range highlight, editor UX |
| 17 | GroupFilter | none | — | source filters exposed through the group column |
| 18 | IntegratedCharts | different | `packages/plugin-charts/src/bridge.ts` | host-supplied chart adapter; no built-in container, range/pivot/cross-filter APIs |
| 19 | MasterDetail | partial | `GridProps.renderDetail`, `tests/browser/nested-sheet.spec.ts` | detail grid options, refresh strategies, `DetailGridInfo` registry |
| 20 | MultiFilter | none | — | combined child filters, floating variant |
| 21 | Notes | none | — | cell notes datasource, popup editor, triggers |
| 22 | PdfExport | none | — | native PDF generation pipeline |
| 23 | Pivot | partial | `plugin-pivot/src/engine/pivot.ts`, `worker/pivot-session.ts` | result-column callbacks, max-columns, pivot+SSRM together, totals modes |
| 24 | RichSelect | none | — | virtualized searchable editor, paged async values |
| 25 | RowGrouping (+Edit, +Panel) | partial | pivot plugin grouping, `core/react/advanced-rows.tsx` | four display types, drop zones, sticky group rows, group value distribution editing |
| 26 | RowNumbers | none | — | generated number column, resizer, selection integration |
| 27 | ServerSideRowModel (+Api) | partial | `plugin-pivot/src/engine/server.ts`, `server-tree.ts`, [ssrm.spec.md](specs/ssrm.spec.md) | request-sequence conformance, transactions, selection state, store APIs |
| 28 | SetFilter | partial | `plugin-pivot/src/react/filters.tsx` (`SetFilter`) | tree list, excel mode, async values, floating filter, handler API |
| 29 | ShowValuesAs | none | — | percent-of-total transforms |
| 30 | SideBar | partial | pivot sidebar | generic host, panel registry, position, resize, instance APIs |
| 31 | Sparklines | different | `plugin-charts/src/sparkline.tsx` | line/area/bar exist in own renderer; cell-renderer contract and options mapping |
| 32 | StatusBar | partial | spreadsheet status bar (`RangeStats`) | panel registry, built-in count/filtered/aggregation components |
| 33 | Toolbar | partial | `pro/src/toolbar/toolbar.tsx` | six built-in item kinds, instance API, find/quick-filter items |
| 34 | TreeData | partial | `GridProps.getChildren`, server tree | path/parentId/nested three-mode client trees, route APIs, filter exclusion |
| 35 | ViewSubscription | none | — | visible-row subscribe/unsubscribe stream |
| 36 | ViewportRowModel | none | — | `setViewportRange` datasource model |

Deprecated wrappers (`RangeSelectionModule`, `MenuModule`, `GridChartsModule`) map to their replacements and need only compatibility-layer recognition, not new behavior.

## Community-surface mapping

| Capability family | Status | Evidence / gap |
| --- | --- | --- |
| Virtual rendering, pins, grouped headers, reorder, resize, wide columns | full | `core/src/react/viewport.ts`, `header-reordering.tsx`, `engine/header-window.ts` |
| Worker sort/filter at 5M rows, JS + WASM engines | full+ | `core/src/worker`, `engine-wasm`; no reference equivalent — superiority surface |
| Editing, IME, undo/redo, validation, bounded paste | full | M3/M4 browser gates; full-row editor and batch session still missing |
| Row selection across pages/keys | partial | `pro/react/row-selection.tsx`; group propagation modes, filtered/page select-all APIs missing |
| Row drag, cell spanning, merged cells | partial | static merges full; callback `colSpan`/`spanRows`, drop-zone indicator API missing |
| Pagination, URL sync, preferences | full | `pro/src/query`, `persistence/`; full `GridState` capture/restore missing |
| Text/number/date/quick/external filters | partial | worker filters + set filter; quick filter, bigint filter, floating filters missing |
| CSV export | full | BOM, CRLF, formula sanitization params need contract-level conformance gate |
| Theming | partial | one `--og-*` token system with host/light/dark; four presets, RTL and 47 locales missing |
| Tooltips, cell styles, value cache | partial | single-field tooltip only; no rule-based cell style module or value cache API |
| Aligned grids, validation overlay, grid state module | none | — |
| Accessibility automation | different | ARIA grid/treegrid + keyboard gates exist; no axe gate yet |
| Locales | partial | en + zh-CN only (`pro/src/react/locale.ts`); target 47 independently authored packs |

## Severity ranking

Ranking weights reference-feature frequency in real applications, unblocking effect on the compatibility facade, and effort.

1. **Foundation (M6):** compatibility facade skeleton, parity harness + conformance gates, contract ledger, locale/theme framework.
2. **Interaction core (M7):** Find, RowNumbers, BatchEdit, RichSelect, full-row editing, column menu + chooser, context-menu tokens, quick filter.
3. **Analytics (M8):** row-grouping display types + totals, aggregation callbacks/filtering, ShowValuesAs, group/multi filters, advanced filter autocomplete, pivot result-column contract, pivot+SSRM.
4. **Row models (M9):** viewport model, infinite model contract, client transactions API, SSRM transactions/selection/request conformance, view subscription, tree-data three modes, master-detail registry.
5. **Documents and polish (M10):** PDF export, calculated/duplicate columns, header edit, notes, AI structured schema, charts container + cross-filter, 47 locales, RTL, axe, themes.
6. **Exceedance (M11):** benchmark ratio enforcement, 5M scale, UMD single-tag, deterministic rebuild, final REPORT.

## Exclusions and deliberate divergences

- License/key/watermark options and the deprecated `GridChartsModule` error placeholder are `excluded` permanently; OpenGrid has no license machinery by design.
- Pixel-identical theme rendering is not a target (ADR 0056). Layout-structure conformance is measured; visual language stays OpenGrid's own.
- The reference's framework wrappers (Angular/Vue) are out of scope; OpenGrid is React-first with framework-free core engines.

## Evidence index

- Reference feature inventory: external workspace `ag-grid-replica/docs/feature-matrix.md` (read as research input; not redistributed).
- Differential gates: `tests/conformance/` (added in M6) with reports under `artifacts/verification/`.
- Per-key ledger: `docs/parity/options-ledger.md` and `docs/parity/api-ledger.md` (added in M6 alongside the generated census).
- Find-service behavioral boundaries and deferred-divergence register: `docs/parity/find-behavior-notes.md` (M7).
- Row-numbers column behavioral boundaries, nested-option support matrix and deferred-divergence register: `docs/parity/row-numbers-notes.md` (M7).
- Batch-edit session wire contracts, deliberate divergences and deferred-boundary register: `docs/parity/batch-edit-notes.md` (M7).
- Rich-select editor flavor matrix, async FSM, param-key dialect and deferred-boundary register: `docs/parity/rich-select-notes.md` (M7).
