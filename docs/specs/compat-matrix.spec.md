# Packed consumer compatibility

| Host | React | Arco | Ant Design | TypeScript |
| --- | --- | --- | --- | --- |
| Legacy | 17.0.2 | 2.62.1 | 5.29.3 | 4.9.5 and 5.9.3 |
| Concurrent | 18.3.1 | 2.62.1 | 5.0.0 | 4.9.5 and 5.9.3 |
| Current | 19.2.0 | 2.66.19 | 5.29.3 | 5.9.3 |

Use explicit versions for release probes. React 19 hosts install both upstream compatibility entry points. Ant Design feedback uses `App.useApp()`. React 17 can mount through `ReactDOM.render`. Its dependencies never statically import `react-dom/client`.

Fixtures install npm tarballs with strict peers and verification checks that every React dependency resolves the expected version. Vite builds the applications before real-browser interaction tests. `skipLibCheck` follows the host convention for third-party declarations. TypeScript still parses the entire exported declaration chain and typechecks fixture call sites.
