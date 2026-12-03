# Pro CRUD contract

Initialize query state atomically from controlled props, valid URL fields and defaults in that order. Column preferences restore asynchronously without delaying the first request. User edits to the form are drafts until submit or debounced auto-search. Changing a tab or filters resets the page in the same commit.

Controlled fields emit change requests. Only new controlled props update the committed snapshot. Deduplicate identical in-flight keys. Abort superseded requests and accept responses only from the current generation. Counts have their own request state and retry. React StrictMode's repeated effects share the same initial request.

Support column widths, visibility, pinning, order and density preferences, query history, and stable selected IDs across pages. Each adapter converts its native column type and reports unsupported fields.

## Spreadsheet editors

Enable editing with `spreadsheet={{ commit, validate }}`. Pro reads each cell through the column accessor and opens the current value type's editor. An application can provide `spreadsheet.value` to adapt its stored values or `spreadsheet.renderEditor` to override a specific editor. Core supplies its text editor when a column has no registered editor. A custom editor receives the scalar value, the initial keystroke, and `save` and `cancel` callbacks.

Set `editable: false` on a column or return `false` from `spreadsheet.canEdit` to disallow inline changes and bulk writes. The validation callback receives the typed patch before the supplied commit returns its authoritative revision and inverse patches. The same history handles builtin and registered editors.

Selection fields save the configured option value. Numeric fields save numbers, cleared non-text values save `null`, and date-time fields save UTC timestamps. Date ranges use ISO date intervals such as `2026-11-10/2026-11-18` in patches. Existing row values containing date arrays still render and filter. The local date-range filter matches overlapping intervals and preserves single-date comparisons.
