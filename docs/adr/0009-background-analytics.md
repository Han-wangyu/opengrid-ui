# 0009. Workers for pivot views and formula sessions

Each analytical feature starts its own Worker when used. Pivot sessions project the required columns and reuse them across axis changes. Superseded requests cannot publish a report. Built-in reducers run in the Worker and custom reducers receive their grouped scalar values in the host, preserving closure behavior and source ordering.

Formula sessions keep the existing parser and dependency graph in the Worker. Callers submit ordered edits and receive affected cells. Error codes cross the Worker boundary as plain data and become typed errors in the host. A host checkpoint records acknowledged raw values so transport failure can recover the active session and retry the interrupted command.

Both packages expose asynchronous sessions alongside their synchronous calculation APIs. Closing a view disposes its session. A browser without a usable Worker executes the same calculation rules in process.
