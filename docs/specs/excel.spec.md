# Workbook import and text

`readWorkbook` yields worksheet rows in workbook tab order. It resolves parts through the package and workbook relationships, including shared string tables stored at custom paths. Chart sheets have no rows. Stopping the iterator closes the active worksheet before another worksheet is opened. Passing an `AbortSignal` cancels the active stream and stops delivery of buffered rows. [SpreadsheetML workbook structure](https://learn.microsoft.com/en-us/office/open-xml/spreadsheet/structure-of-a-spreadsheetml-document)

The reader indexes ZIP metadata, keeps the shared string table for lookup, and decodes worksheet XML in chunks of at most 64 KiB. Reading compressed worksheets uses the browser's `DecompressionStream` with `deflate-raw`, available starting with Chrome 103, Firefox 113 and Safari 16.4. [Browser compatibility data](https://github.com/mdn/browser-compat-data/blob/main/api/DecompressionStream.json)

## SpreadsheetML text

`writeWorkbook` encodes text cells and sheet names as SpreadsheetML escaped strings. It preserves carriage returns, XML control characters and ordinary strings containing literal tokens such as `_x000D_`. Cell line feeds and tabs use literal text. The sheet name attribute uses escaped line feeds and tabs.

`readWorkbook` decodes escapes in shared strings, inline strings, cached formula values and sheet names. It decodes each rich text run before joining the runs, so fragments from adjacent runs cannot form a new escape. Phonetic annotations stay out of the returned cell text. [Microsoft SpreadsheetML escape rules](https://learn.microsoft.com/en-us/openspecs/office_standards/ms-oi29500/d34ae755-c53f-4a44-a363-c6dd3ee018a4)

Rows continue to arrive through the async iterator. An authoring tool can put text in the shared string table while OpenGrid writes inline strings. The browser import test uses an independently generated workbook with shared strings, rich runs and literal escape tokens.
