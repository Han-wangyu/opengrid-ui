# Cancel streaming import at the source

CSV import used to check its signal after an input chunk arrived. A pending read could leave the consumer waiting indefinitely, and another row from a buffered chunk could arrive after cancellation. A large synchronous producer could also prevent the browser from handling a cancel action.

Share cancellation-aware reads between CSV import and workbook IO. Cancel and release a stream reader when its signal aborts. Request iterator cleanup when the source offers `return()`, and let an aborted consumer finish even while that cleanup is pending. Parse CSV in bounded slices, preserving parser and decoder state between slices. Reject trailing characters after a closing quote so a malformed field cannot silently change its value. [CSV field syntax](https://www.rfc-editor.org/rfc/rfc4180.html#section-2)

The documentation example gives each import its own abort signal. Starting a file, cancelling an import, or leaving the example ends the previous reader. A completed preview stays visible while another file is read or cancelled.
