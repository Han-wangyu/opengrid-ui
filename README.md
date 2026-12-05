# OpenGrid

OpenGrid is an MIT-licensed React data grid for CRUD, large local datasets, and spreadsheet editing. Use it with Arco Design, Ant Design, or the host-neutral ProGrid.

[Live documentation and sandbox](https://han-wangyu.github.io/opengrid-ui/) · [GitHub releases](https://github.com/Han-wangyu/opengrid-ui/releases) · [简体中文](https://han-wangyu.github.io/opengrid-ui/?lang=zh)

## Install

Install the Core and Pro packages from npm.

```sh
npm install @opengrid-ui/core @opengrid-ui/pro
```

GitHub Releases also provides versioned tarballs with SHA-256 checksums.

<!-- release-install -->
```sh
release=https://github.com/Han-wangyu/opengrid-ui/releases/download/v0.1.51
npm install "$release/opengrid-ui-core-0.1.51.tgz" "$release/opengrid-ui-pro-0.1.51.tgz"
```
<!-- /release-install -->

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

For native tokens and scoped tooltips, install `@opengrid-ui/arco` or `@opengrid-ui/antd` and import its `ProGrid`. Check the peer versions and React 19 setup in the [packed React and TypeScript compatibility matrix](docs/specs/compat-matrix.spec.md).

ProGrid automatically sorts and filters local datasets above 5,000 rows in a Worker. Plain pages slice the supplied data directly. The [local query contract](docs/specs/pro-crud.spec.md#local-datasets) describes refresh and data ownership.

Pass `pageData` for a page already fetched by the host. Send the current rows and full result count, and use `pager={false}` to keep the host's pagination controls. [Host-owned pages](docs/specs/pro-crud.spec.md#host-owned-pages)

Enable cell editing by passing a `spreadsheet.commit` handler. Pro uses each column's value type for the editor and respects column-level edit permissions during inline edits and pastes. The [Pro contract](docs/specs/pro-crud.spec.md#spreadsheet-editors) describes value adapters and custom editors.

Enable Core header reordering with `<Grid columnReordering />`. Drag the grip, activate two grips, or focus a grip and press an arrow key. The [Core contract](docs/specs/core-engine.spec.md#column-reordering) covers grouped headers and storing column order.

Use `useServerTree` with Core to expand remote groups in place. The [server-side row model contract](docs/specs/ssrm.spec.md) describes block requests, projections and retries.

Configure a pivot report with `PivotSidebar`. The sidebar controls result columns, filters and grouping, and applies filters through the existing pivot Worker. [Pivot sidebar](docs/specs/analytics.spec.md#pivot-sidebar)

The installed packages include `dist/llms.txt` and `dist/skills/opengrid/SKILL.md`. Coding agents can read the guide and migration instructions from the same version as the installed package.

## Packages

| Package | Provides |
| --- | --- |
| `core` | Real DOM virtualization, column pinning and reordering, keyboard selection, TSV, edit transactions and Worker data windows |
| `pro` | Query schema, tabs, controlled state, URL history, preferences and paged selection |
| `arco`, `antd` | Scoped tokens, locale and column migration |
| `engine-wasm` | Numeric sort, filter and aggregation, plus [incremental formula sessions](docs/specs/analytics.spec.md#formulas) |
| `plugin-pivot` | Grouping, [Worker and WASM pivot views](docs/specs/analytics.spec.md#pivot), advanced filters and [lazy server groups](docs/specs/ssrm.spec.md) |
| `plugin-excel` | Styled multi-sheet XLSX and streaming CSV/XLSX IO ([workbook text contract](docs/specs/excel.spec.md)) |
| `plugin-charts` | Sparklines, conditional formatting and [charts from a spreadsheet selection](docs/specs/charts.spec.md) |

## Verify

Use Node.js 22, Corepack, and stable Rust with the WebAssembly target for repository builds. Consumers install the already-built packages.

```sh
corepack enable
rustup target add wasm32-unknown-unknown --toolchain stable
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm verify:m4
```

The [live comparison](https://han-wangyu.github.io/opengrid-ui/benchmark/?engine=compare) sends the same navigation and sort commands to the JS and Rust/WASM workers on 50,000 or 500,000 rows. The [reference benchmarks](docs/benchmarks/m5-reference.json) measure each engine independently. Read [AGENTS.md](AGENTS.md), the [contribution guide](CONTRIBUTING.md), or the [agent skill](skills/opengrid/SKILL.md) before changing the public contract.
