# Read chart selections in bounded windows

The chart menu asked the grid source for its entire selection at once. A source with a per-request limit could reject a large selection or return fewer rows than the chart expected. A slow read could finish after a newer menu action or a source change and publish an older chart.

Read the captured selection through the clipboard window reader and yield between windows. Validate the length of every returned block. Assemble the existing selection snapshot in display order, preserving the visual row indices used by expanded details. The chart adapter receives one complete result.

Tie pending selection reads to their menu action and data view. A newer custom menu action, a replacement view, or an unmount ends the read. A source that finishes a pending request later may resolve its own promise. Core drops that response and starts no further windows for the ended read.
