# Reveal keyboard rows inside the viewport

The virtualizer includes rows that intersect the visible window. A keyboard move to an intersecting row can leave the active cell partly covered by the sticky headers or a pinned summary. The active descendant can already refer to that cell while the user can see only part of it.

Use the row's logical bounds and the body viewport to compute the nearest scroll offset that reveals it. For a row taller than the body, use the nearest offset that fills the body with that row. Map the offset onto the physical scroll track and round toward the edge being revealed. Read the live scroll position for each key press. The imperative `scrollToRow` method still aligns the requested row to the top when the track permits it.

The packed React 17 regressions measure the active cell against both sticky boundaries. They cover fixed and variable heights, an eight-million-pixel track with 500,000 rows, and keyboard jumps to each endpoint. The existing merged-cell cases verify anchor navigation and editing. The grid follows the WAI-ARIA active descendant pattern. [WAI-ARIA keyboard focus guidance](https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/#kbd_focus_activedescendant)
