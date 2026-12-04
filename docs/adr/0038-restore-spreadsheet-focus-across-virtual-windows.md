# Restore spreadsheet focus across virtual windows

An empty selection gave a focused grid no active descendant. When the viewport unmounted a selected cell, a subsequent focus entry left the grid active without a cell.

Use the first mounted cell in the visible viewport as the initial keyboard target. Treat focus and selection independently, including while data loads. Remember the last selected position for focus return. Reveal that position using the virtual scroll geometry, and keep an active merge in view when any of it is already visible. Pointer activation applies to the clicked cell without first restoring an earlier viewport.

The grid exposes one focus target for its scroll surface. A focusable control inside a cell keeps its own native focus handling. The painted focus indicator follows the mounted active descendant. [WAI-ARIA active descendant guidance](https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/#kbd_focus_activedescendant)
