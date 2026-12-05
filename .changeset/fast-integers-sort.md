---
"@opengrid-ui/engine-wasm": patch
"@opengrid-ui/plugin-pivot": patch
---

Use stable counting sort for dense integer ranges in the native engine. Preserve equal-value order across filter, ascending and descending operations, with radix sorting for sparse and non-integer values.
