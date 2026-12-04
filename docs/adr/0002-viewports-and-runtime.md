# 0002. Viewport rendering and runtime

Use the framework-independent TanStack column model with an empty row list. Resolve the visible row range arithmetically and map large logical heights into an eight-million-pixel scroll track. The worker owns the typed data and order index. The React layer requests a short prefetched chunk of current columns and renders only visible rows plus overscan.

Partition column offsets by pin pane when building the layout. On scroll, binary-search the center offsets and walk the mounted range. Build a leaf-to-ancestor index from TanStack's pane header groups and keep each group's first logical column and full span for ARIA. Visual bounds follow the overscanned leaves in the current window.

The viewport reads the header row count from the same index, including when no center columns are present. TanStack's header-group accessors check leaf visibility on each call, so Core reads the pane groups when building or replacing the column layout.

Keep Node and pnpm as the CI and publishing baseline. Local Bun 1.4.4 ran the icon build wrapper, documentation generator, Vitest coverage smoke test and all three Playwright M0 tests with the installed toolchain. Some commands still start Node subprocesses. This confirms a useful local option and gives no reason to adopt a second package manager or change the browser runtime.

Bun also passed the 500,000-row JS and WASM browser benchmark. Both runtimes measured the same raw assets. The Core gzip result was 17,529 bytes under Node 22.23.5 and 17,612 bytes under Bun 1.4.4 at level 9. The payload report identifies the runtime and zlib version so reference measurements can be compared within the same toolchain.
