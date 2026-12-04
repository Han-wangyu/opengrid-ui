# Preserve sign and gaps in inline charts

A data bar drawn from the left edge can make a negative value look like a short positive value. A line or area subpath containing only a move command leaves its isolated data point invisible.

Use a common zero position for signed data bars and draw each bar between zero and the clamped value. Keep the existing scale for nonnegative domains. Allow the host to choose a negative color and omit the bar for zero or missing data.

Draw isolated sparkline values with a zero-length segment and a round cap. Keep gaps at missing observations and give zero-height columns no fill. Verify the rendered pixels in a packed grid alongside the geometry tests.
