# Drag spreadsheet ranges across virtual windows

Spreadsheet range selection and the fill handle captured the pointer on the originating cell. That cell can disappear as its row or column leaves the virtual window. The gesture also stopped extending when the pointer stayed at the edge of the visible cells.

Capture the pointer on the starting cell or handle. Transfer capture to the owning grid after the pointer passes the drag threshold so clicks stay on the originating element. During a drag, the body scrolls near its top and bottom edges and the unpinned columns scroll near the center pane edges. Use the scroll offsets and existing row and column geometry to resolve the logical end cell even while the next data window is loading. When motion reaches another grid, stop scrolling the original grid. [Pointer capture](https://developer.mozilla.org/en-US/docs/Web/API/Element/setPointerCapture)

Stop scrolling when the gesture ends or loses capture. Escape clears the preview and cancels an outstanding fill. On drop, submit the fill through the same edit queue and history as a fill within one viewport. Keep the last pinned column's handle within reach when the browser draws a scrollbar over its edge.
