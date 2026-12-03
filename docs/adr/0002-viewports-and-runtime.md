# 0002. Viewport rendering and runtime

Use the framework-independent TanStack column model with an empty row list. Resolve the visible row range arithmetically and map large logical heights into an eight-million-pixel scroll track. The worker owns the typed data and order index. The React layer requests a short prefetched chunk of current columns and renders only visible rows plus overscan.

Keep Node and pnpm as the CI and publishing baseline. Local Bun 1.4.4 ran the icon build wrapper, documentation generator, Vitest coverage smoke test and all three Playwright M0 tests with the installed toolchain. Some commands still start Node subprocesses. This confirms a useful local option and gives no reason to adopt a second package manager or change the browser runtime.
