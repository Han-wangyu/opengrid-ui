# Validate and cancel spreadsheet selection reads

The status bar previously aggregated a short window and displayed partial totals as if it had all selected rows. Copy and chart actions discarded late results in the UI while their row sources still waited for cancelled work.

Use the bounded selection reader for the status bar, clipboard and custom menu snapshots. Validate each window before passing its values to the consumer. Pass the active selection or action signal to `GridRowSource.read`, and pass a summary signal through the optional `GridRowSource.summarize` callback. Pro forwards that signal while projecting out its selection checkbox column.

Core stops waiting promptly when the action is cancelled. Providers can observe the signal to release their own resources. Built-in Worker summaries still use the direct scalar response for the active view.
