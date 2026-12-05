# Keep flat server windows complete and cancellable

In a flat server viewport, a block containing fewer rows than its total promised caused the grid to label the following rows with earlier positions. Flat sources also continued fetching after Core abandoned a viewport.

Validate block totals and shape once in the block cache shared by the two server models. A malformed block publishes no rows or totals. A flat read uses its source length and returns the full in-bounds window. A valid result with a smaller total can still update the host so it can provide a resized source.

Pass the viewport lifetime signal to the standard row read, including through ProGrid's checkbox projection. The block cache keeps a request while any reader uses it. A cancelled block with no readers cannot populate the cache when a late reply arrives.
