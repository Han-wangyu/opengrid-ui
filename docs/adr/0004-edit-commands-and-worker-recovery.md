# 0004. Spreadsheet edits and worker recovery

The grid tracks range coordinates separately from edit mode. Spreadsheet writes use stable row and column identities from a single read window. Validation completes before submission, and large rectangles are grouped into columnar patches. Every commit produces inverse patches for Undo and Redo, which submit new transactions at the current revision.

The recovering worker retains a source checkpoint and the ACKed edit log. It rebuilds the dataset and current view definitions after a transport failure. Only the current command is retried after recovery. Dataset epochs and request IDs isolate responses across resets. The recovering client serializes reads and writes and exposes an explicit restart for hosts and tests.

The recovering client captures inputs before queueing a command. The owned dataset copy and accepted edit values define replay even when the host reuses its buffers. The client sends the same captured edit on a transport retry, so the transaction ID continues to identify the same values.
