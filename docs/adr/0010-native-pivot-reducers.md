# 0010. Native pivot reducers

The pivot Worker prepares group indices once per layout. For datasets of at least 50,000 rows it can send each numeric measure column through the Rust kernel once and share the resulting statistics among sum, average, minimum and maximum reducers. The Worker retains projected data and the kernel retains its numeric columns when a layout changes.

JavaScript preserves column identity, sparse combinations, record counts and source order. It also runs host-defined reducers on the values for each group. The WebAssembly kernel preserves JavaScript's signed-zero extrema and ignores the same non-finite inputs.

The pivot tarball bundles the existing Rust artifact at build time. The Worker loads it on demand and can render the same report with the JavaScript implementation when WebAssembly is unavailable.
