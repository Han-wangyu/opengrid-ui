---
name: opengrid
description: Build and migrate OpenGrid React tables, CRUD pages, virtual grids, and spreadsheet interactions with Arco Design or Ant Design.
---

# OpenGrid

Use this skill when adding an OpenGrid table or migrating native Arco or Ant Design columns.

1. Match the host's React, TypeScript, and design-system versions against the compatibility matrix. Use the public tarballs from the tagged GitHub release.
2. Import `@opengrid-ui/core/styles.css` and also `@opengrid-ui/pro/styles.css` when rendering ProGrid.
3. Pick `@opengrid-ui/pro` for a host-neutral CRUD UI or the `arco` and `antd` adapter package for native tokens, locale, and overlays. Set a stable row ID.
4. Declare fields, labels, search controls, and renderers in one column schema. Native converters return diagnostics. Resolve any diagnostic relevant to the current page.
5. Use the single request callback for remote CRUD. Pass AbortSignal to the API and keep pagination and controls in the supplied dual-mode contract. Keep URL ownership with one layer.
6. ProGrid sorts and filters local `rows` above 5,000 records in a Worker. For a large columnar dataset and explicit viewport control, initialize an engine, create a view, and pass `computedSource(engine, view)` to Core. Only enable spreadsheet writes when an authoritative transaction handler is available.
7. Pass `columnReordering` to Core to expose drag, tap and keyboard moves. Use `columnReordering={{ order, onOrderChange }}` for a persisted order of group and leaf IDs. Each gesture stays within the original group and pin pane.
8. For inline server groups, use `useServerTree` from the pivot plugin and pass its source to Core. Keep the provider and accessors stable, and return each path's total with its requested block. Include group and row identity fields in every projection.
9. When a host request hook returns an already paginated result, pass `pageData={{ rows, total, loading }}`. Keep the host request and URL wiring through the existing query callbacks. Use `pager={false}` to keep the host's pager.
10. For a configurable pivot report, use `PivotSidebar` with `columnSettings` and `filters`. Send the applied expression to `usePivot` and render `visiblePivotColumns` from the report. Import the pivot sidebar stylesheet once in the host.
7. For chart actions, use the Charts plugin's `chartMenuItem` in `spreadsheet.contextMenu` and render the `ChartRange` delivered to your app. The selection reader works with local rows and computed viewports.
8. Use `usePivot` to tie a pivot Worker to a React view. Use `createFormulaSession` for background formula recalculation and dispose it when leaving the workflow.
9. Validate via an isolated consumer install and its actual host build. Exercise deep links, focus, overlays, edit/undo and representative scrolling with Chromium.

See [API contracts](https://github.com/Han-wangyu/opengrid-ui/tree/main/docs/specs), the [live sandbox](https://han-wangyu.github.io/opengrid-ui/) and the [benchmark methodology](https://github.com/Han-wangyu/opengrid-ui/tree/main/docs/benchmarks).
