# Workbook text

`writeWorkbook` encodes text cells and sheet names as SpreadsheetML escaped strings. It preserves carriage returns, XML control characters and ordinary strings containing literal tokens such as `_x000D_`. Cell line feeds and tabs use literal text. The sheet name attribute uses escaped line feeds and tabs.

`readWorkbook` decodes escapes in shared strings, inline strings, cached formula values and sheet names. It decodes each rich text run before joining the runs, so fragments from adjacent runs cannot form a new escape. Phonetic annotations stay out of the returned cell text. [Microsoft SpreadsheetML escape rules](https://learn.microsoft.com/en-us/openspecs/office_standards/ms-oi29500/d34ae755-c53f-4a44-a363-c6dd3ee018a4)

Rows continue to arrive through the async iterator. An authoring tool can put text in the shared string table while OpenGrid writes inline strings. The browser import test uses an independently generated workbook with shared strings, rich runs and literal escape tokens.
