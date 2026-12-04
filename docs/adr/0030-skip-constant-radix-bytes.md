# Skip constant bytes in the native numeric sort

Stable radix sorting used eight passes for every numeric column. Integer-like columns often share several bytes in their sortable floating-point encoding, so those passes copied indices without changing their order.

Record which bytes vary while creating the keys. Run stable passes only over those bytes. Copy back from the spare buffer if the number of passes is odd. Keep the current encoding, ordering of equal keys, and numeric edit behavior.

Use the same packed React 17 fixture for both Workers. It checks the full and filtered row counts and the first and last visible windows. The scale command records timings through the frame that displays the result.
