# Server-side tree windows

## Context

The pivot plugin already coalesces server reads for a single path. An in-place expansion must preserve the rest of the tree and address large branches through the same virtual scrollbar.

## Decision

Represent the flattened tree as ordered spans of server positions. Expanded groups contribute their own spans between the parent's rows. Compute the total by adding span lengths and find the first span in a viewport by binary search. Requests only cover intersecting blocks, and adding a 500,000-row branch only adds spans for its visible expansion structure.

Share the existing server block cache between the flat and tree APIs. The tree adds query-scoped expansion state, a retry record for failed blocks, and references to the most recent viewport. Core receives the latest sparse tree window through the optional source capability. Row keys combine group paths and leaf identity, so loaded rows keep their controls when the layout changes. The dense `GridRowSource.read` method remains available to existing consumers and rejects if a tree window is incomplete.

Core releases a viewport when its bounds, source or mounted lifetime changes. A block request runs while any reader needs it. A microtask gives the replacement window time to retain shared blocks before the cache cancels abandoned ones. Query and projection snapshots keep issued blocks associated with the submitted values.

## Verification

Engine tests cover large ranges, duplicate leaf IDs in separate paths, empty groups, retries, and a server that completes after query cancellation. Packed browser tests hold requests while expanding and folding a group, reach the final leaf of a 500,000-row branch, and change a query during a retry.
