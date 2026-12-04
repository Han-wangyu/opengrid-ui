# Query startup owns the first commit

A controlled prop can arrive while mounting with a saved search. Committing the change immediately can reset a linked page, discard restored filters, and push an extra history entry. A provider change or browser navigation can also arrive while the restore is pending.

The controller keeps initialization independent of request status. It collects controlled props and URL fields around the optional restore deadline, then commits once and replaces the current URL. The initial rows and category counts use that same snapshot. An explicit user query can commit sooner and supersede the restore.

The controller keeps unapplied drafts and partially acknowledged intent fields through startup. A restoration attempt belongs to one active lifecycle, allowing React StrictMode to reuse it and a disconnected controller to release it.
