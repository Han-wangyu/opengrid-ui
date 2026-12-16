# 0057. GridOptions/GridApi compatibility facade

The gap audit requires name-level accounting for 491 reference `GridOptions` keys and 272 `GridApi` methods. OpenGrid's native surface is React components and hooks; rewriting it into an options-object API would break the workspace invariant that keeps framework-free engines separate from React bindings. Instead a dedicated package owns the imperative compatibility facade.

## Structure

A new `@opengrid-ui/compat` package depends on Core, Pro and the plugins through their public entries and never reaches into their internals. It exposes `createGrid(element, options)` which mounts the React tree itself, returning a versioned `GridApi`-shaped object, plus `defineOptions` for typed option construction. React stays a peer dependency; the engine and query layers remain framework-free.

The facade holds one translation layer in each direction. Option objects are normalized into OpenGrid column definitions, row sources and query intents. API calls are translated into store commands, controller intents or engine requests, and reference events are re-emitted from OpenGrid state subscriptions. Names and call shapes follow the published reference declarations; the implementations are independent and route through OpenGrid's own contracts, including epoch/generation cancellation and bounded window reads.

## Coverage ledger

Every reference key and method has one row in a machine-readable ledger (`scripts/parity/ledger/*.json`) with status `active`, `mapped-pending` (recognized and typed, behavior scheduled in a named milestone) or `excluded` with a written reason. A parity check script reproduces the census counts from the official npm declarations and fails unless contract coverage is at least 98% with every gap justified. Documentation renders the ledger into `docs/parity/options-ledger.md` and `api-ledger.md`.

`active` means the call runs real OpenGrid behavior and has a test. `mapped-pending` keys are accepted without crashing, emit a development diagnostic naming the milestone, and never pretend to succeed at data-affecting work — read methods return documented empty results, write methods reject. This keeps migration experiments honest while the behavior backlog closes.

## Permanent exclusions

License, watermark and key-management options and APIs are excluded categorically under ADR 0056. Framework-wrapper-only surface (Angular/Vue bootstrap) is excluded because the package is React-only. Deprecated aliases map to their replacement when one exists; otherwise they are excluded with the deprecation noted.

## Verification

The compatibility package joins the packed-host matrix like every other package, including the TypeScript 4.9 fixture and strict tsc. Its behavior is exercised through the differential battery: the same fixture script drives a reference evaluation-mode grid and an OpenGrid facade grid, and conformance assertions compare wire formats, request sequences, event traces and DOM probe contracts.
