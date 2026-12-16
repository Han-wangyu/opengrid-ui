const edges = {
  icons: [], core: ['icons'], pro: ['core', 'icons'], compat: ['pro', 'core', 'icons'],
  antd: ['pro', 'core'], arco: ['pro', 'core'], 'engine-wasm': ['core'],
  'plugin-pivot': ['core', 'engine-wasm'], 'plugin-excel': ['core'], 'plugin-charts': ['core'],
};
module.exports = {
  forbidden: [
    { name: 'no-cycles', severity: 'error', from: {}, to: { circular: true } },
    ...Object.entries(edges).map(([name, targets]) => ({
      name: `layers-${name}`, severity: 'error', from: { path: `^packages/${name}/src/` },
      to: { path: '^packages/', pathNot: `^packages/(?:${[name, ...targets].join('|')})/` },
    })),
  ],
  options: { doNotFollow: { path: 'node_modules|/dist/' }, tsConfig: { fileName: 'tsconfig.json' }, tsPreCompilationDeps: true },
};
