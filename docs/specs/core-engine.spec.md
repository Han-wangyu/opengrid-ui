# Core engine contract

`Grid.onVisibleRowIdsChange` reports loaded body row IDs in visual order when the visible set changes or the source is replaced. The visible set is measured inside the sticky panes and includes partially visible rows. Overscan, unloaded positions and detail panels stay outside the set. Grid supplies its canonical row ID as the optional third argument to `GridColumn.value`, including for pinned rows.

The viewport uses half-open row ranges and explicit column IDs. The DOM cell budget follows the current viewport, visible pinned columns, and overscan. TanStack owns column compilation, grouped headers, widths, pinning, and ordering. The row hot path reads direct row arrays for small datasets and compute windows for large datasets.

Built-in compute views have a `viewVersion` that changes when their sort or filter definition is replaced or their dataset is reset. `computedSource` forwards that version and the data revision with every read. Callers of the lower-level engine methods can forward both values from `view()` to pin window and summary requests. The recovering Worker preserves the caller's view version through replay. The viewport discards superseded reads while the host publishes the refreshed source.

`GridRowSource.read` accepts an optional `AbortSignal` after the column IDs. Core aborts an outstanding viewport read when its row window, column projection, source, or lifetime ends. An aborted viewport never replaces the rendered rows or raises a viewport error. Direct callers can supply their own signal when the source supports cancellation.

On horizontal scroll, Core binary-searches the first intersecting center column and walks the visible range plus pinned columns. Header ancestry is indexed with the TanStack column layout. Each scroll visits the ancestor paths of mounted leaves, with the visual bounds clipped to the mounted columns. A group's ARIA index and span describe its full logical range within its pin pane.

Scaled scrolling maps the physical scroll bounds to the full logical row range. It preserves the first and last reachable rows. All index probes use zero-based coordinates. ARIA indices are one-based and include header rows.

Keyboard movement reveals the active spreadsheet row within the body between the sticky headers and pinned rows. The viewport moves to the nearest offset that shows the complete row. If the row is taller than the body, the grid moves only as far as needed to fill the available space with that row. The grid retains DOM focus and references the mounted active cell through `aria-activedescendant`.

On first focus, a spreadsheet starts at the leading data cell in the loaded viewport. Its focus indicator and active descendant are available independently of the selection. If a requested data window is still loading, the active descendant becomes available as soon as the visible cells mount. On return to the grid, the viewport reveals the active cell from the last selection, including after the selection is cleared. A visible portion of an active merged cell is enough to restore focus there. [WAI-ARIA active descendant guidance](https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/#kbd_focus_activedescendant)

Use `Ctrl+A` or `Command+A` to select all data cells, `Shift+Space` to select the active row, and `Ctrl+Space` to select the active column. The active cell stays in place while these shortcuts change the range. Editing and directional navigation start at that cell, and clipboard and summary operations use the selected range. A controlled selection can acknowledge the new endpoints in a later render. [WAI-ARIA data grid keyboard interaction](https://www.w3.org/WAI/ARIA/apg/patterns/grid/)

## Merged cells

`cellSpans` uses local row positions and visible leaf column IDs. A span stops at the end of the data or its column's pin pane. Core indexes these rectangles with the column layout and only projects the spans intersecting the mounted row and column windows. The grid paints a clipped span once and uses its original row and column for its value, ID, ARIA coordinates and edits.

Pinned columns stay above center spans. Painting stays inside the physical scroll track, including when a span covers a larger logical height. With spreadsheet mode enabled, clicking or dragging onto a span selects its anchor. Arrow keys, Enter and Tab can leave the span from its corresponding edge, and F2 opens the anchor editor even when the anchor row has scrolled away while part of the span is still mounted.

The editor occupies the visible part of the span within its pinned or center pane. Opening the default text editor focuses it without shifting the scroll position. Edits use the original anchor row and column.

## Edit and selection contracts

An edit transaction checks its base revision and schema version before it writes any cell. An ACK includes inverse cell patches. Undo and redo submit new transactions against the current revision.

Inline edits, paste, fill, undo and redo enter the command queue in input order. Paste and fill capture row and column identities from the visible ordering when requested. When commands overlap, validation and patch preparation account for earlier successful writes to those cells. A failed command leaves history intact and releases the next command.

Paste and fill read one window at a time against the captured source and column projection. Window sizes use up to 4,096 rows and target 32,768 cells. All windows must arrive in full before patch preparation or validation starts. A short or failed read rejects the whole edit. Replacing the definition of a captured computed view also rejects the edit, even at the same data revision. Preparation can yield between windows. Each successful action submits one transaction and has one undo step.

TSV accepts a terminal line break and preserves explicitly quoted empty cells, including a blank final single-cell row. Characters after a closing quote must start a new field or row.

Pass `spreadsheet.parsePaste` to decode each clipboard field before batch validation. The callback receives its text, target row, column ID and current scalar value. Its result is the proposed cell value, so `null` clears a cell. A parse error rejects the batch. Without a callback, Core uses the current scalar value to interpret the text.

When `renderDetail` contains another grid, keyboard shortcuts, clipboard events and cell editing apply to the closest grid. Selection and fill gestures use points within the grid where the drag began. Interactive descendants such as text inputs retain their own editing, clipboard and context menu behavior.

Hold a selection drag or fill handle near a body edge to scroll across virtual rows. The center pane edges scroll across virtual columns. The gesture continues when the origin scrolls out of view, using the data coordinates for the new endpoint. Release the handle to apply the fill as one edit. Escape or loss of capture clears the preview and cancels the fill.

An expanded detail occupies a visual row in its parent. Parent spreadsheet navigation skips the detail. Copy, paste, fill and the status bar use the data rows covered by the range in their display order. Each pasted line advances one data row. Public cell coordinates and `aria-rowindex` retain their visual positions.

Copy reads and encodes selected ranges in order, with one data window in flight per copy. Window sizes use up to 4,096 rows and target 32,768 cells. The browser receives one plain-text clipboard item after all windows arrive. The same row source and column IDs serve the entire copy. A short window or a failed read rejects the write. Starting another copy aborts the signal for the earlier copy's source read.

The `patchCommit` bridge submits one transaction per spreadsheet action. It sends edits of at least 128 cells as columnar patches. On a single typed numeric column, the JavaScript sort can reuse a dense projection of edited values. The projection holds one column per dataset and preserves the original input buffers.

Spreadsheet context menu actions can call `context.readSelection()` to read the selected rectangle containing the clicked cell. The snapshot includes its bounds, column IDs in display order, and scalar cell values. When the grid has expanded details, `rowIndices` provides each returned data row's zero-based visual index. Core reads the active row source so offscreen rows and authoritative edits are included. The Charts plugin uses this contract to generate chart data without coupling Core to a chart library.

The selection read uses the same bounded windows as clipboard copy and resolves with the full snapshot after all windows arrive. A short or failed window rejects the read. A newer custom menu action, replacement of the grid's data view, or grid unmount aborts the source signal and resolves the previous selection read to `undefined`.

## Scroll benchmark

`pnpm verify:bench` records Chromium's production-build scroll benchmark with the JavaScript Worker. The M4 and M5 gates also run the same 500,000-row scroll with the Rust/WASM Worker. Each pass starts from a sorted view and advances 36 pixels per animation frame. A 250 ms warm-up precedes the roughly two-second measurement.

The first and last measured frames mark the Chrome DevTools trace. The report's `rendererHeap` includes the first, highest and last V8 used-heap samples from that renderer thread, the peak's offset from the start, and the sample count. The report keeps the legacy `heapBytes` point measurement after tracing. Heap observations cover renderer-thread JavaScript allocations. Browser process memory, Worker isolates and WASM linear memory have separate accounting.

The gate requires a complete trace with heap samples, 58 fps or more, zero blank frames and zero tasks of 50 ms or longer. The long-task observer also covers the warm-up and drains pending records at the end of the pass. The trace files and report are written to `artifacts/benchmark/`.

## Selection summaries

The spreadsheet status bar computes Count, Sum, Average, Min, and Max for the selected rectangles. By default it reads bounded blocks, verifies their lengths, and applies `spreadsheet.value` to preserve custom projections. A short or failed read reports through `spreadsheet.onError`. Overlapping rectangles contribute once per occurrence. Changing the selection aborts the previous read and discards its late response.

Set `spreadsheet.statusBar` to `'source'` when the source's raw cells agree with `spreadsheet.value`. With `computedSource` and a built-in Worker, the summary reads the current view and returns five scalars. A custom source can implement `summarize` with the same half-open ranges and column order. Its optional second argument is the selection's `AbortSignal`. Sources without that method use the bounded block path. Pass `false` to hide the status bar.

## Server tree windows

A `GridRowSource` can provide an optional `tree` viewport. Its `peek` method synchronously returns cached rows, and its `read` method fills the requested window. Both arrays align with the zero-based start index and use an `undefined` slot for an unavailable row. Keep the dense base `read` method for consumers that need every row in a range.

Core passes an optional `AbortSignal` as the fourth argument to `tree.read`. The signal ends when the viewport changes or the grid unmounts. Sources can use it to release pending work while keeping blocks shared by other active readers.

For each available row, `GridRow.tree` supplies the depth and the group's expansion state and actions. Core uses treegrid semantics for those rows. Provide a new source when the flattened layout or branch states change so Core can request the updated view.

## Column reordering

Pass `columnReordering` to show a grip on every movable Core header. Drag a grip to a compatible header's leading or trailing half. The center pane scrolls when the pointer approaches its edges. To move by one position, focus the grip and use Left or Right. To move with a single-pointer tap sequence, activate the source grip and then the destination grip. Escape cancels the current drag or picked grip.

Leaves and complete groups can move among siblings in the same pin pane. Moving a group moves all its descendants together. A group split across panes anchors each occupied pane. Column widths, sorting, and edit history continue to use column IDs. Spreadsheet selections and cell spans remain at their visual row and column coordinates.

Set `reorderable: false` on a column or group to anchor it. Its grip is hidden and siblings in each occupied pane can move on their own side of it.

```tsx
const [order, setOrder] = useState<readonly string[]>([]);

<Grid
  columns={columns}
  rows={rows}
  getRowId={row => row.id}
  columnReordering={{ order, onOrderChange: setOrder }}
/>;
```

Use `defaultOrder` to initialize an uncontrolled grid. The order is a list of definition IDs that prioritizes siblings independently. Unknown IDs are ignored. Omitted siblings follow specified siblings in definition order. Each completed move proposes the complete tree's IDs in preorder, including group IDs. A controlled grid renders new positions when the host applies an order. Override the grip label and status announcements through `labels.move`, `labels.picked`, and `labels.moved`.

## Row reordering

Pass `onRowMove` to make data rows movable. Drag a row grip toward the first or last visible data row to scroll the body. The drag can continue after the starting row leaves the virtual window. Drop on a data row to request a move to its position. A source-backed destination must be loaded, and replacing the source view cancels an outstanding move.

Use Arrow Up or Arrow Down on a focused grip to move one data position. To move with clicks or taps, activate the source grip and then the destination grip. Press Escape to cancel. The callback receives both stable row IDs and zero-based visual positions, and the host applies its own reorder policy. Pinned summary rows and expanded detail panels do not accept moves. Override the grip and status text through `rowLabels`.

For a flat local array, use `reorder` to apply the proposed positions.

```tsx
import { Grid, reorder } from '@opengrid-ui/core';

<Grid rows={rows} columns={columns} getRowId={row => row.id}
  onRowMove={(from, to) => setRows(current => reorder(current, from.index, to.index))}
/>
```
