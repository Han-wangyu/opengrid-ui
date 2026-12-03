# ProGrid reads whole-query exports from a versioned source

ProGrid's export hook receives the currently loaded page. A paginated endpoint can serve a different result between page requests, so a full workbook needs a host-owned snapshot.

When the host provides an opener, Pro captures the visible column order and the query associated with the accepted page. The host opens a fixed revision for that query and provides ordered blocks. Pro checks each block's revision and length and exposes the rows as one async iterable.

The host chooses the snapshot store, the Excel plugin encodes the workbook, and the export handler saves it. An abort signal connects the toolbar, the data source, and the writer. Pro closes the snapshot when the handler settles. Existing page-only callbacks and CSV keep their loaded rows.
