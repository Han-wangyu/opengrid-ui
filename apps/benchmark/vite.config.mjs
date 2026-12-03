import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  resolve: { dedupe: ['react', 'react-dom'] },
  build: {
    rollupOptions: {
      output: { manualChunks: { 'react-runtime': ['react', 'react-dom'] } },
    },
  },
});
