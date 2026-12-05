# Contributing

OpenGrid is a pnpm workspace. Use Node.js 22 and stable Rust with the WebAssembly target. Start with the compatibility setup in [README.md](README.md), then run `pnpm verify:quick` after changing a package.

Keep runtime dependencies in the owning package. Use a published entry point between packages. Pure algorithms belong in their engine module, with React bindings and host design-system integrations at the edge. Keep CSS scoped to the grid and avoid putting raw row data in DOM attributes.

For package or API changes, run `pnpm verify:matrix` to test npm tarballs in isolated hosts. For interactions, run `pnpm verify:e2e`. Match desktop theme screenshots on the build platform. The manual Verify workflow can capture new Linux baselines for review alongside the relevant visual change.

Add a Changeset for changes that affect users with `pnpm exec changeset add`. Include the expected interaction or performance budget in the PR and link the relevant contract from [docs/specs](docs/specs/). The [publishing guide](docs/releasing.md) covers the version and changelog update.
