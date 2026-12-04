# Propagate workbook export cancellation

Checking the signal after receiving a row leaves cancellation pending whenever an async source is waiting. It also lets a writer complete an empty or buffered workbook after cancellation. Compression of a large in-memory sheet can keep the browser from handling the cancel action.

Give each export a lifetime signal that follows the caller and sink failures. Flush ZIP batches before pulling more data. Observe the signal while awaiting the next row or a sink write, request cleanup on failure, and release the writer lock. Periodically yield a browser task during long local exports. Begin closing the sink once the archive is complete and the operation is active.

The regressions exercise already-cancelled exports, stalled row reads and writes, independent sink failure, and cancellation during a 50,000-row export in a packed browser host.
