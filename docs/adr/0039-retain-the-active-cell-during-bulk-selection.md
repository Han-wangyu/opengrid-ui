# Retain the active cell during bulk selection

Select All put the range endpoint at the last logical cell. The spreadsheet also used that endpoint as its active cell. When virtualization kept that cell outside the DOM, the grid lost its active descendant and keyboard commands could target the far end of the sheet.

Keep the active cell when a keyboard shortcut selects the whole sheet, row or column. The emitted selection describes the full rectangle. The spreadsheet associates the active cell with the accepted range using both endpoints. Controlled hosts can apply the proposed rectangle in a later render. Directional moves and editing use the active cell, while copy and summary use the selected rectangle.

The Worker summary regression checks all 14 million cells with one range request alongside the active descendant and viewport position. The packed-host regressions cover scope shortcuts, full-column copy and delayed controlled acceptance. [WAI-ARIA data grid keyboard interaction](https://www.w3.org/WAI/ARIA/apg/patterns/grid/)
