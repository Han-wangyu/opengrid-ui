# Summarize spreadsheet selections next to the data

The spreadsheet status bar used the same materialized selection as copy and chart actions. Selecting 500,000 rows by 28 columns sent all 14 million values to the browser thread before computing five statistics.

Give computed views an optional summary request over ordered half-open ranges. Both built-in Workers compute the same statistics against the current revision and transfer only the result fields. A spreadsheet opts into raw source values when they match its cell accessor. Other spreadsheets retain their accessors and aggregate bounded reads, yielding during long selections and abandoning superseded reads.

Browser coverage checks the full 500,000-row totals and the Worker payload on both backends. The engine contracts also cover filtered order, edits, repeated cells across ranges, and revision rejection.
