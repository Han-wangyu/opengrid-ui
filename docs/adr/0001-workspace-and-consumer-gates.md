# 0001. Pack-first compatibility

Use a pnpm workspace and Turborepo with individual package builds. esbuild builds ESM bundles and TypeScript emits declarations in their original module layout.

The matrix stages normalized manifests, then invokes npm pack. Isolated npm consumers install the generated tarballs with strict peer validation. React 19 setup belongs to the fixture entry points so the published libraries themselves keep React 17-compatible imports.

Ant Design 5.0.0 has no App export. The React 18 fixture verifies its contextual `Modal.useModal()` and `message.useMessage()` hooks. The React 17 and 19 fixtures verify `App.useApp()` on Ant Design 5.29.3. The adapter's lower peer boundary therefore stays at Ant Design 5.0.0.
