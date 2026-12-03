# Pro CRUD contract

Initialize query state atomically from controlled props, valid URL fields and defaults in that order. Column preferences restore asynchronously without delaying the first request. User edits to the form are drafts until submit or debounced auto-search. Changing a tab or filters resets the page in the same commit.

Controlled fields emit change requests. Only new controlled props update the committed snapshot. Deduplicate identical in-flight keys. Abort superseded requests and accept responses only from the current generation. Counts have their own request state and retry. React StrictMode's repeated effects share the same initial request.

Support column widths, visibility, pinning, order and density preferences, query history, and stable selected IDs across pages. Each adapter converts its native column type and reports unsupported fields.
