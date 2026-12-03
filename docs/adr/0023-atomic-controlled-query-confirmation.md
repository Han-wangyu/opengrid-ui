# Controlled query acknowledgements can span renders

A category change can propose both a category and a page reset. A host may apply the two callbacks in separate renders. Committing the first confirmation would expose a query that the original intent never requested.

The controller tracks the fields required to confirm an intent. Until each field matches, the grid retains the committed values for those fields. Independent host values can update other fields during the wait. A newer intent can use a controlled value the host has already supplied. If the host supplies a different value for an affected field, that update supersedes the intent.

The completed intent commits the query once and keeps its original reason. The resulting URL and request share one query. A history replay keeps its prior entry, and refreshing during confirmation reads the committed query.
