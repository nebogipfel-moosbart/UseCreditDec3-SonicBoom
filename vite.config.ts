import { defineConfig } from 'vite';

// base './' makes the built folder work from any sub-path on any static server.
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    target: 'es2020',
    sourcemap: false,
  },
  worker: {
    format: 'es',
  },
});
