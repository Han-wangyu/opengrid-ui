# 0008. Automatic Worker for large local Pro queries

Use a dedicated Worker for local sorting and filtering when Pro receives more than 5,000 rows. The host runs column accessors and builds projections for the requested operations. Numeric projections transfer as typed arrays, and the Worker caches the columns it receives and the most recent ordered view. The host receives indexed pages and renders the original records.

The in-process path and the Worker share text, date range, exact match, and ordering rules. Request IDs keep Worker replies attached to their operation and the query controller remains the commit point. Source replacement, explicit refresh and unmount discard cached data. Unsorted and unfiltered pages slice the input directly, and host-managed sources keep their own execution paths.
