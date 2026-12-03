# Pivot sidebar, report columns and filters

## Context

A pivot view combines layout, filtering and column presentation. Filters must run against the same source that feeds grouping and aggregation, and hiding a report column should remain a view operation.

## Decision

Keep the existing controlled layout on `PivotSidebar` and accept optional settings for result columns and filters. Use report IDs for the column order and visibility. The host chooses how to store those preferences. The filter tab edits a draft and emits the applied expression.

Carry filter expressions in the pivot layout. The session projects each filter field when needed, and the Worker evaluates the expression before aggregation. Native aggregation uses the same numeric buffers across filter applications and computes report buckets only for matching rows. In-process pivot and grouping calls share the evaluator.

Ship scoped optional CSS for the sidebar. Links between tabs and panels use ARIA, and the layout accepts keyboard or pointer controls.

## Verification

Browser tests check column visibility and ordering without additional pivot requests, group-field placement, filter application, and column reuse on 500,000 records. Engine tests compare filtered JavaScript, native and in-process results.
