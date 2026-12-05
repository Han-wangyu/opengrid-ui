# Capture bulk edits in bounded windows

Paste and drag fill previously asked the row source to return the entire destination in one call. A source with a per-read limit could reject an edit spanning several thousand rows.

Use the selection reader to capture one window at a time. Capture starts at dispatch and uses the same source and column projection throughout. All windows must validate before patch preparation starts. If a source read rejects or its view expires, the command queue reports the failure and leaves history intact.

Prepare the patches in row windows and yield between windows when the main-thread budget is spent. Fill can reference its original seed cells anywhere in the captured range. The command queue still applies earlier acknowledged writes by cell identity. Submit one patch transaction so one undo restores the full range.
