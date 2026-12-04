# Copy spreadsheet ranges in bounded windows

Copy requested every row of a selection at once and built a complete value matrix on the main thread before encoding TSV. A 500,000-row column therefore required a 500,000-row Worker reply. A wide selection could stall cursor movement during encoding.

Capture the ranges, data source and visible column IDs at invocation. Read one bounded window at a time, encode it as TSV, and retain only the encoded text for the write. Yield between windows after spending a small slice on the main thread. Preserve TSV delimiters across windows and between selections.

Begin the clipboard write during the user gesture with a promised plain-text payload. Browsers with the text-only write API use the same encoder. A failed or short read rejects the entire write, and a newer copy stops earlier reads from advancing. [ClipboardItem draft specification](https://w3c.github.io/clipboard-apis/#clipboarditem) · [WebKit clipboard security](https://webkit.org/blog/10855/async-clipboard-api/)
