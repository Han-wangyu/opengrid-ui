# 0058. Relocate the generic notify queue into Core as `NotifyQueue`

The compat package's ESM gzip ceiling is fixed at 10 kB. During M7 the
find-service port placed its change-notification state machine
(`FindNotifier`: versioning, subscriber set, parked bump/dispatch frames,
reentrant run holds) inside `@opengrid-ui/compat`, even though the machine
has zero framework and zero find-specific coupling — it only needs a host
with a `destroyed` flag and an `emitEvent()` hook.

## Decision

Move the machine into `@opengrid-ui/core` as `NotifyQueue`
(`packages/core/src/engine/notify-queue.ts`), exported from the Core engine
barrel with a generic `NotifyHost` interface. The compat find engine imports
it and passes itself as the host; no call-site logic changes. The move is a
clean-room rename, not a port of any upstream code: the queuing semantics are
OpenGrid's own, designed against the observed reference event contract
documented in `docs/parity/find-behavior-notes.md`.

## Why Core

AGENTS.md requires framework-free algorithms and state machines to live
physically in `src/engine/`, separate from React bindings. The queue has no
imports beyond its host interface, so it satisfies that rule as written;
keeping it in compat only existed because find was its first consumer.
Moving an entire module out of the gzip-bounded package removes the whole
module body from the compat measurement (the re-export boundary costs under
30 gzip bytes), which micro-trims inside compat cannot achieve. The Core
package has its own 45 kB ceiling with ample headroom.

## Consequences

The compat ESM bundle drops by roughly 216 gzip bytes, returning the package
under its 10 kB ceiling. Core gains one engine module and its unit tests
(the 16 notifier tests move with the code and run unchanged against
`NotifyQueue`). Future Core-level features needing parked, reentrant-safe
event delivery reuse the same queue instead of reintroducing a parallel
machine in compat.
