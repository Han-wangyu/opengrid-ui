# Workbook import and export

## Streaming import

`readCSV` reads UTF-8 from a `Blob`, a byte `ReadableStream`, or an async iterable of byte chunks. It preserves quoted delimiters, line endings and doubled quotes across chunk boundaries. A closing quote must be followed by the configured delimiter, a record boundary or the end of the file. [CSV field syntax](https://www.rfc-editor.org/rfc/rfc4180.html#section-2)

Pass `signal` to stop a pending read or discard CSV rows buffered in the current chunk. Aborting cancels the active stream and unlocks it immediately. For an async iterable, the importer calls `return()` when available and can reject before the producer has finished its cleanup. Breaking out of the iterator closes the active input. [Readable stream cancellation](https://streams.spec.whatwg.org/#rs-default-reader-cancel)

CSV decoding processes at most 64 KiB per slice and gives the browser a chance to handle user input during consecutive slices. XLSX import also yields between chunks during long reads. The documentation example previews the first 40 rows, cancels the previous import when a new file is selected, and keeps the last completed preview on cancellation.

`readWorkbook` yields worksheet rows in workbook tab order. It resolves parts through the package and workbook relationships, including shared string tables stored at custom paths. Chart sheets have no rows. Stopping the iterator closes the active worksheet before another worksheet is opened. Passing an `AbortSignal` cancels the active stream and stops delivery of buffered rows. [SpreadsheetML workbook structure](https://learn.microsoft.com/en-us/office/open-xml/spreadsheet/structure-of-a-spreadsheetml-document)

The reader indexes ZIP metadata, keeps the shared string table for lookup, and decodes worksheet XML in chunks of at most 64 KiB. Reading compressed worksheets uses the browser's `DecompressionStream` with `deflate-raw`, available starting with Chrome 103, Firefox 113 and Safari 16.4. [Browser compatibility data](https://github.com/mdn/browser-compat-data/blob/main/api/DecompressionStream.json)

## Streaming export

`writeWorkbook` returns XLSX bytes for an in-memory export. With `sink`, it writes the archive in batches and returns an empty byte array after the sink closes. Each batch respects sink backpressure before pulling more rows. Long exports from local data yield periodically so the browser can render and handle cancellation.

Pass an `AbortSignal` to cancel before export starts, while waiting for an async row, or while writing to the sink. Cancellation requests iterator cleanup and signals the sink through its writable stream controller. The export rejects even if an external operation takes longer to finish cleanup. An independent sink failure also stops a waiting row source. Closing the sink is the commit point for a complete ZIP archive. Publish streamed bytes only after the export succeeds. [Writable stream abort semantics](https://streams.spec.whatwg.org/#writable-stream-abort)

## SpreadsheetML text

`writeWorkbook` encodes text cells and sheet names as SpreadsheetML escaped strings. It preserves carriage returns, XML control characters and ordinary strings containing literal tokens such as `_x000D_`. Cell line feeds and tabs use literal text. The sheet name attribute uses escaped line feeds and tabs.

`readWorkbook` decodes escapes in shared strings, inline strings, cached formula values and sheet names. It decodes each rich text run before joining the runs, so fragments from adjacent runs cannot form a new escape. Phonetic annotations stay out of the returned cell text. [Microsoft SpreadsheetML escape rules](https://learn.microsoft.com/en-us/openspecs/office_standards/ms-oi29500/d34ae755-c53f-4a44-a363-c6dd3ee018a4)

Rows continue to arrive through the async iterator. An authoring tool can put text in the shared string table while OpenGrid writes inline strings. The browser import test uses an independently generated workbook with shared strings, rich runs and literal escape tokens.
