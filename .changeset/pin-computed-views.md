---
"@opengrid-ui/core": patch
---

Pin computed reads to the captured view definition and data revision. Reject a bulk edit if sorting or filtering replaces its view during capture, and discard obsolete viewport responses during edit refresh.
