# Pro CRUD contract

Initialize each query field from controlled props first, followed by valid URL fields, the saved query, and defaults. The initial query replaces the current browser history entry. Column preferences restore asynchronously alongside the first request.

Providing `persistence.restoreQuery` lets Pro wait for a saved query. Set `persistence.queryRestoreTimeoutMs` to change the default 180 ms deadline. While it waits, Pro collects the latest controlled props and URL values and uses the current rows provider at the first commit. A rejected or late restoration falls back to the other sources. A user action that commits a query can start loading earlier. The first committed query also starts the independent category count request.

User edits to the form are drafts until submit or debounced auto-search. Pending edits survive the initial restore. Changing a tab or filters resets the page in the same commit.

Use a distinct `urlSync.namespace` for each grid on a shared page. Back and Forward replay a grid's query when its decoded pagination, sort, filters or category change. Changes to another namespace, host parameters or the fragment preserve the grid's pending auto-search and controlled acknowledgements. An actual query replay keeps its historical page and URL entry and uses the normal request cancellation rules. [HTML session history traversal](https://html.spec.whatwg.org/multipage/browsing-the-web.html#update-document-for-history-step-application)

Controlled fields emit change requests. A query intent that changes several controlled fields waits for all of them to be confirmed. Each confirmation may arrive in a separate render. A value the host has already supplied counts as confirmed. The query and URL then update together. An unrelated host update can commit while confirmation is pending. A host value outside the proposal and its previous values supersedes the pending intent. Deduplicate identical in-flight keys. Abort superseded requests and accept responses only from the current generation. Counts have their own request state and retry. React StrictMode's repeated effects share the same initial request.

Support column widths, visibility, pinning, order and density preferences, query history, and stable selected IDs across pages. Each adapter converts its native column type and reports unsupported fields.

## Column preference profiles

`persistence.key` and the storage adapter identify a column preference profile. Reuse the same adapter object while its storage target stays the same. A new profile opens with its own defaults while the storage read runs. The response fills untouched fields in that profile. Accepted controlled props determine their corresponding visible fields, and local edits made during the read take precedence over the saved values for those fields.

Once restored, a profile saves edits after a short debounce. Changing the profile or unmounting flushes a pending save for the restored profile. Writes are ordered for the same key and adapter. A grid that opens that profile on the same page waits for its earlier write before reading. Other profiles can load and save independently. If a read fails, `onError` receives the error and the grid uses in-memory preferences for that profile visit.

## Row selection

Enable `selectable` and supply stable row IDs across the result set. Start with `defaultRowSelection` or control the keys with `rowSelection` and apply proposals from `onRowSelectionChange`. Provide `batchAlertRender({ ids, clear })` for actions on the full selection across pages. The batch clear action clears all keys.

In paged grids, the header checkbox selects the current result page. It shows a mixed state when only some of the page is selected. Toggling a fully selected page removes its keys and preserves the keys selected elsewhere. Row and page controls are disabled while the displayed result belongs to an earlier query. For a host-managed page, supplying `pageData.query` also distinguishes a refresh of the current page from a retained earlier page. Without that metadata, loading or error status disables the controls.

For an unpaged `source`, the header is labelled **Select visible rows**. It acts on the loaded body rows that intersect the viewport. Prefetched rows, pinned rows and unloaded positions are outside its scope. Pinned rows can be selected individually. Source row selection uses `GridRow.id`. Source projection requests carry schema column IDs.

## Category navigation

Each visible category level has one stop in the normal tab order. Use the horizontal arrow keys to move focus and request the adjacent category, wrapping at the ends. Home and End move to the first or last category. Tab enters a visible child level at its selected category or its first item. The grid panel is labelled by the most specific selected category.

Focus can move before the host accepts a category. A controlled value determines selection and which results are requested. After initialization, a host-driven change to the category, filters, or sort order returns to page one when Pro owns pagination. A host-controlled page remains authoritative.

## Column filters

Set `filter: true` to open a column's schema input beside its header. The dialog inherits the owning grid's theme and locale. It starts from the committed value, moves focus to the input, and discards its temporary edits on Escape or outside dismissal. Escape and actions return focus to the filter button.

Search replaces only the committed condition for that column. Clear filter removes it. Each change uses the query controller's normal page reset and controlled-value semantics. The query form reflects the accepted column value and retains its other drafts. The header dialog never schedules its own auto-search.

## Column order and exports

Set `columnReordering` to enable the Core grips on ProGrid headers. Drag within a pin pane, activate two grips, or move with the arrow keys. The selection checkbox column keeps its position. Whole visible groups carry their hidden columns when moved.

Header moves and toolbar column settings share the `columnOrder` preference. Use `defaultColumnOrder` for an initial preference or pair `columnOrder` with `onColumnOrderChange` for controlled order. The object form of `columnReordering` also accepts `order`, `defaultOrder`, `onOrderChange` and custom grip labels. The top-level Pro order props take precedence over their respective aliases. The emitted preference includes hidden leaves and can be stored through the existing persistence adapter.

CSV and Excel export snapshots enumerate visible schema leaves in the current left, center, and right pane order. The synthetic row selection column is omitted. For paged grids, the default export uses the loaded page and its query metadata.

For an unpaged `source`, CSV and the Excel callback read the complete captured view in 512-row windows. The capture includes the source, its length, and the ordered visible columns at the time of the click. Supply a dedicated source object for each data view so readers can finish against the requested view. A source that expires or returns a short window fails the current export. CSV downloads after the last window succeeds, and the toolbar can cancel either format while a virtual export is running.

Use `source.rows` in the Excel callback to consume a virtual export. It is a single-pass async iterable. The default virtual snapshot's `revision` identifies this capture within the export session. Use `openExportSnapshot` to supply a server revision and a dedicated Excel reader.

Use `snapshotCSV` to serialize a snapshot's in-memory `rows` synchronously.

## Full-query Excel export

Supply `openExportSnapshot` alongside `exportXlsx` to export all matching rows. Pro calls the opener with the last accepted result's filters, sort order, and active tab. The opener receives the query without pagination and an abort signal. For host-owned pages, set `pageData.query` to the query associated with the displayed page.

Return an `ExportRowSource<T>` with a fixed `revision` and `total`. Implement `read([start, end], revision, signal)` to return the rows in that half-open range and the revision read. Pro requests ordered blocks of 512 rows by default. Set `blockSize` to match the provider's limit. The host must serve each range from the same result revision, in query order.

`exportXlsx` receives `source.rows` as a single-pass async iterable, plus `source.total`, `source.revision`, and `signal`. Read the iterable in the handler and await the workbook writer before returning. For example, feed an async cell-row generator into `writeWorkbook` from `@opengrid-ui/plugin-excel` and save the resulting bytes after checking the signal. The handler's `rows` contains the loaded page. Paged CSV uses the loaded page, and virtual CSV uses the view supplied to the grid.

Each block must contain the requested number of rows and the opened revision. A mismatch fails the export. Cancelling returns the toolbar to its ready state and aborts the current signal. Pro stops yielding buffered rows and releases an active source even when a pending read ignores its signal. If a source opens after cancellation, Pro closes it without passing it to the workbook handler. Unmounting the grid also aborts its active export. Implement optional `close()` to release the host resource, and pass the signal through the provider and writer to stop work they own.

## Local datasets

With more than 5,000 local `rows`, Pro runs sorting and filtering in a browser Worker. It extracts the sort and filter columns through the schema accessors and renders the original row objects from the returned positions. Page changes reuse the computed view. An unfiltered, unsorted page uses a direct slice. Small datasets and browsers that cannot load the Worker use the same query rules in process. A supplied `request` or `source` uses its existing data path.

An unfiltered sort by a single numeric column uses stable radix ordering. Equal values, including signed zeros, keep their input order in either direction. Mixed values, `NaN`, filters, and multiple sort columns use the general query comparison.

Treat `rows` and `columns` as snapshots. Replacing either snapshot rebuilds local projections. Call `refresh()` after updating data in place or changing what an accessor reads from external state. Switching to a host-managed provider or unmounting the grid releases its Worker.

## Host-owned pages

Use `pageData` when a host's request hook already returns the current page and the full result count. Pro renders the supplied rows and uses `total` for its paginator. The host publishes the next page through props when its request completes.

```tsx
<ProGrid
  columns={columns}
  getRowId={row => row.id}
  pageData={{ rows: pageRows, total, loading, refresh }}
  pagination={pagination}
  onPaginationChange={setPagination}
/>;
```

`pageData` takes precedence over `request`, `source`, and local `rows`. Pro emits query intents through its existing callbacks and leaves page requests to the host. Use `pager={false}` to keep a host paginator. The host may supply `loading`, `error`, `refresh`, and `updatedAt` for Pro's feedback and refresh controls. If the host displays a prior result while fetching a new query, pass that result's `query` in `pageData` so exports describe the visible rows.

## Spreadsheet editors

Enable editing with `spreadsheet={{ commit, validate }}`. Pro reads each cell through the column accessor and opens the current value type's editor. An application can provide `spreadsheet.value` to adapt its stored values or `spreadsheet.renderEditor` to override a specific editor. Core supplies its text editor when a column has no registered editor. A custom editor receives the scalar value, the initial keystroke, and `save` and `cancel` callbacks.

Set `editable: false` on a column or return `false` from `spreadsheet.canEdit` to disallow inline changes and bulk writes. The validation callback receives the typed patch before the supplied commit returns its authoritative revision and inverse patches. The same history handles builtin and registered editors.

Selection fields save the configured option value. Numeric fields save numbers, cleared non-text values save `null`, and date-time fields save UTC timestamps. Date ranges use ISO date intervals such as `2026-11-10/2026-11-18` in patches. Existing row values containing date arrays still render and filter. The local date-range filter matches overlapping intervals and preserves single-date comparisons.

Clipboard paste reads the same column schema. Numeric cells accept scalar numbers even when the target is blank. Percentages accept either a fraction or a percent suffix. Selection and badge cells resolve a copied raw value first, then an exact option label. An existing matching value resolves colliding spellings. Invalid or unresolved values reject the batch. Dates use ISO syntax, date-times save UTC values, and intervals can have an open end.

Register a `ValueType.parsePaste` callback for custom clipboard text. Its `ValuePasteContext` contains the text, current scalar value, locale, and any column options or currency. A host can supply `spreadsheet.parsePaste` for row-specific rules or to choose a different input format. Columns without a schema parser use Core's scalar inference.
