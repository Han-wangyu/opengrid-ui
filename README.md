# OpenGrid

OpenGrid is an MIT-licensed React data grid for CRUD, large local datasets, and spreadsheet editing. Use it with Arco Design, Ant Design, or the host-neutral ProGrid.

[Live documentation and sandbox](https://han-wangyu.github.io/opengrid-ui/) · [GitHub releases](https://github.com/Han-wangyu/opengrid-ui/releases) · [简体中文](https://han-wangyu.github.io/opengrid-ui/?lang=zh)

## Install

The first release is distributed as npm-compatible tarballs on GitHub. Install Core and Pro together so the package manager can resolve both scopes from the same release.

```sh
release=https://github.com/Han-wangyu/opengrid-ui/releases/download/v0.1.0
npm install "$release/opengrid-ui-core-0.1.0.tgz" "$release/opengrid-ui-pro-0.1.0.tgz"
```

```tsx
import { ProGrid } from '@opengrid-ui/pro';
import '@opengrid-ui/core/styles.css';
import '@opengrid-ui/pro/styles.css';

const rows = [{ id: 'A-104', name: 'Lumen', amount: 230 }];

export function Invoices() {
  return (
    <ProGrid
      label="Invoices"
      rows={rows}
      getRowId={row => row.id}
      columns={[
        { id: 'name', title: 'Account', query: true },
        { id: 'amount', title: 'Amount', valueType: 'money', sortable: true },
      ]}
    />
  );
}
```

For native tokens and scoped tooltips, add the Arco or Ant Design adapter tarball and import its `ProGrid`. Check the [packed React and TypeScript compatibility matrix](docs/specs/compat-matrix.spec.md) for peer versions and React 19 setup.

## Packages

| Package | Provides |
| --- | --- |
| `core` | Real DOM virtualization, pinning, keyboard selection, TSV, edit transactions and Worker data windows |
| `pro` | Query schema, tabs, controlled state, URL history, preferences and paged selection |
| `arco`, `antd` | Scoped tokens, locale and column migration |
| `engine-wasm` | Numeric sort, filter and aggregation, plus an incremental formula sheet |
| `plugin-pivot` | Grouping, pivot, advanced filters and server-side blocks |
| `plugin-excel` | Styled multi-sheet XLSX and streaming CSV/XLSX IO |
| `plugin-charts` | Sparklines, conditional formatting and chart adapters |

## Verify

Use Node.js 22, Corepack, and stable Rust with the WebAssembly target for repository builds. Consumers install the already-built packages.

```sh
corepack enable
rustup target add wasm32-unknown-unknown --toolchain stable
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm verify:m4
```

The measured results and the workload are recorded in [the reference benchmark](docs/benchmarks/m4-reference.json). The app and Node tools report new measurements independently of the library claims. Read [AGENTS.md](AGENTS.md), the [contribution guide](CONTRIBUTING.md), or the [agent skill](skills/opengrid/SKILL.md) before changing the public contract.
