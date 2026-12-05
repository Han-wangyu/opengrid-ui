# Use counting sort for dense integer ranges

In the five-million-row packed browser workload, the first WASM sort spent most of its time inside the Worker. The existing radix implementation builds encoded keys and makes several passes over the row indices, even for the small integer range in this workload.

Apply stable counting sort when all selected values fit signed 32-bit integers and the inclusive value range is at most the number of selected rows. The histogram and the output each use at most one 32-bit entry per selected row. Reverse the order of bucket offsets for descending sorts and traverse rows in their original order for both directions.

Check eligibility on the requested indices and the current values, including the edit overlay. Sparse ranges, fractional values and non-finite values use radix sort. Both paths use the same WASM entry point and return the same index representation.
