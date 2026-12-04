# Reorder rows across virtual windows

The native drag on a row grip depended on mounted source and destination rows. It could not move beyond the current viewport in the half-million-row fixture. The grip also had no keyboard action.

Use the same pointer capture and edge scrolling as spreadsheet gestures. Once a drag begins, the grid holds capture. Use the virtual body geometry to pick the drop position even after the source row unmounts. A nested grid owns its own gestures. Pinned rows and expanded detail panels stay outside the set of data rows that a user can move or target. [Pointer Events](https://www.w3.org/TR/pointerevents3/#pointer-capture)

Keep `onRowMove(from, to)` as the host's commit point. Positions contain stable row IDs and zero-based visual indices. A source-backed grid requires a loaded destination and cancels a move if the host replaces the view. Clicking or tapping the source and then the destination grip offers an alternative to dragging. Arrow keys on a grip move one data position, and Escape cancels a pending move. [WCAG guidance on dragging alternatives](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html)
