# Host-owned pages in ProGrid

## Context

Some applications load pages through an existing request hook, with pagination and filters owned by the application's URL. The local `rows` input applies Pro's own pagination to a complete dataset. These applications need to supply a page and its server total while retaining their request lifecycle.

## Decision

Add `pageData` for an externally fetched page. Pro renders those rows directly, displays the host's request state, and continues to emit the same query intents. Switching into this mode cancels pending Pro requests and releases the local query engine. The host can provide the query attached to the visible result for export and the refresh action for toolbar and error feedback.

The `pager` option lets a host keep its native paginator alongside the grid.

## Verification

The packed React 17 fixture starts on page three, then verifies pagination, loading, retry, and export of a retained result. It also switches providers with a request still in flight and checks the result after switching back.
