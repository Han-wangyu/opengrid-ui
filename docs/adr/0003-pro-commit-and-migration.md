# 0003. Pro query commits and column migration

A query controller merges controlled inputs, URL state and defaults before the first request. It batches tab and filter changes with the page reset, remembers host-controlled intents until acknowledged and sequences requests through an abortable generation. Tab counts have their own request slot. Column preferences restore after initial rendering. Explicit query restoration has a deadline and yields to the current URL and controlled props.

The first migration slice maps IDs, nested data paths, grouped headers, pixel widths, alignment, pinning, renderers, ellipsis and primitive filter options. Dynamic width, native comparator and callback behavior require host mapping and are reported by the converter. Ant Design title callbacks receive the empty native context. Use the Pro query hook for live context.

Use a bundled font in the fixture screenshot so local and CI browsers measure the same glyphs. Typography for consumers still inherits from their design system.
