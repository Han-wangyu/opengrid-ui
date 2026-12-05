# Export virtual row sources in windows

ProGrid can render a viewport from a row source with no page array. Before this change, both toolbar exports derived their rows from that array and wrote only headers for a virtual view with data.

Capture the active source, its length, and the visible column order at the export click. Adapt it to the existing revision-scoped export reader and validate each window before yielding its rows. Use the same cancellation and error state for CSV and Excel. A supplied Excel opener takes precedence and can validate a provider revision.

Encode CSV in batches and publish one download after reading the complete view. Hand an async row iterable to the Excel callback. Paged CSV and Excel keep using the loaded page unless the host supplies a full-query Excel opener.
