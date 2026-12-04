# Release the export toolbar when the user cancels

A host can hold the promise that opens an export snapshot or reads a block even after receiving an abort signal. Waiting for that promise left the Cancel button visible and prevented the user from exporting a newer query.

Cancellation releases the toolbar's job slot immediately. The cancelled job retains ownership of any source it opens and closes that source exactly once. Row delivery observes the same abort signal while waiting for a block and between rows. A late block can settle independently of the workbook handler.

The host still owns its requests and final save. Forward the signal into the provider and workbook writer, and check it before saving a file.
