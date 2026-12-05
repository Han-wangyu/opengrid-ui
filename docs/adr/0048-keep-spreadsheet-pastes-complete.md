# Keep spreadsheet pastes complete

A source could return a prefix of an edit window, and the command turned the available rows into an accepted transaction. A copied single-column range could also lose its empty last row because the serialized text ended with an ordinary record separator.

Check each captured edit window before preparing or committing patches. A length mismatch rejects the command through the existing spreadsheet error callback, leaves history intact, and permits the next queued command to run.

Encode a single empty field with quotes. This preserves the empty record through clipboard blocks and still lets a parser accept an ordinary terminal separator. A quoted TSV field must end at a field or record boundary. Reject the paste if text appears between the closing quote and that boundary.
