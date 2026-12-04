# Packed consumer compatibility

| Host | React | Arco | Ant Design | TypeScript |
| --- | --- | --- | --- | --- |
| Legacy | 17.0.2 | 2.62.1 | 5.29.3 | 4.9.5 and 5.9.3 |
| Concurrent | 18.3.1 | 2.62.1 | 5.0.0 | 4.9.5 and 5.9.3 |
| Current | 19.2.0 | 2.66.19 | 5.29.3 | 5.9.3 |

Use explicit versions for release probes. React 19 hosts install both upstream compatibility entry points. Ant Design feedback uses `App.useApp()`. React 17 can mount through `ReactDOM.render`. Its dependencies never statically import `react-dom/client`.

Fixtures install npm tarballs with strict peers and verify that every React dependency resolves the expected version. Vite builds the applications before real-browser interaction tests.

Each compiler checks the application fixture with legacy Node resolution. A separate ESM fixture imports all nine packages and the Core `engine` and `worker-host` subpaths with `Node16` and `NodeNext` resolution. TypeScript 5 also checks `Bundler` resolution. These checks report diagnostics for the fixture and every shipped OpenGrid declaration, with third-party semantic diagnostics outside the gate.

Published declarations use explicit ESM relative specifiers and are checked with TypeScript 4.9 wherever the host matrix supports that compiler.

## Ant Design CSS variable themes

Ant Design 5.12 and later can enable CSS variable mode through the host ConfigProvider. On React 17, supply a root `theme.cssVar.key` in the host. Each `AntdGridTheme` using explicit light or dark mode creates a stable key for its own theme and inherits the host's other CSS variable settings, including the prefix. Use `mode="host"` to inherit the host's theme and key. React 18 and 19 use Ant Design's generated keys. [Ant Design v5 theme requirements](https://5x.ant.design/docs/react/css-variables/)

The React 17 fixture checks both production colors and development diagnostics. The adapter assigns theme and popup scope on one ConfigProvider and carries the inherited key into host mode.
