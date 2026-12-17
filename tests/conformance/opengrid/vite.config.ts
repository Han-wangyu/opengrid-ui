import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const docsNodeModules = fileURLToPath(new URL('../../../apps/docs/node_modules', import.meta.url));
const dist = (pkg: string) => fileURLToPath(new URL(`../../../packages/${pkg}/dist`, import.meta.url));

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      'react/jsx-runtime': `${docsNodeModules}/react/jsx-runtime.js`,
      'react-dom/client': `${docsNodeModules}/react-dom/client.js`,
      react: `${docsNodeModules}/react`,
      'react-dom': `${docsNodeModules}/react-dom`,
      '@opengrid-ui/core': dist('core'),
      '@opengrid-ui/pro': dist('pro'),
      '@opengrid-ui/plugin-pivot': dist('plugin-pivot'),
      '@opengrid-ui/compat': dist('compat'),
    },
  },
  build: {
    outDir: '../../../artifacts/conformance-fixture/pages/opengrid',
    emptyOutDir: true,
  },
});
