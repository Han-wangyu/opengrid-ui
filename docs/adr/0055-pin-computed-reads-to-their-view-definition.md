# Pin computed reads to their view definition

A sort can replace the definition behind a compute view ID while the dataset revision stays the same. During an 8,200-row paste, replacing the sort after the second window redirected rows in the final window. A viewport request started just before an undo could also report the old data revision after the undo succeeded.

Give each built-in compute view a version. A new definition or dataset receives a new version, and rereading an equivalent view keeps its version. A computed row source captures the view ID, definition version and data revision for all its reads. Low-level callers can pass the version returned from `view()`.

The recovering Worker keeps caller versions stable and translates them to the current Worker's view versions after replay. The Worker identifies superseded reads in its reply. The viewport drops them as it waits for the new source. Explicit paste, fill, copy and selection reads keep the failure so a consumer can respond to a range that has lost its captured view.
