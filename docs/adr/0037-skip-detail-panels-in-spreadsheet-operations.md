# Skip detail panels in spreadsheet operations

An expanded detail adds a visual row to its parent. Its row data is also used to render the detail content. Sharing those coordinates with the spreadsheet caused navigation to land on the detail container, copying to repeat the parent row, and pasting to use a line on the detail before the next data row.

Keep public selection and viewport coordinates in visual order. Build a sparse index of expanded detail positions when the local row model is flattened. Keyboard navigation steps past detail rows. Clipboard, fill and summaries translate the range to data row positions before reading or editing. A chart snapshot can retain the visual index of each returned data row for fallback category labels.

Transactions capture real row IDs before entering the command queue. The detail content is separately focusable through its own controls. The sparse index is allocated only when details are expanded.
