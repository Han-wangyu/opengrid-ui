# OpenGrid

A React data grid for enterprise CRUD and spreadsheet workflows, with Arco Design and Ant Design adapters. OpenGrid is developed in the open under the MIT license.

The project is in development. The [status board](docs/progress/STATUS.md) links to current results and the [roadmap](docs/ROADMAP.md) lists the criteria for each release milestone.

## Develop

Use Node.js 22 or newer and the pnpm version pinned in `package.json`.

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm verify:m0
```

The matrix gate packs the workspace libraries and installs them into isolated React 17, 18 and 19 hosts. Reports are written to `artifacts/verification/`.
