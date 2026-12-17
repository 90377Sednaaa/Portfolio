import { defineConfig } from 'vite';

// Relative base so the built site works from any path
// (root domain, GitHub Pages project page, or a sub-folder).
export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
  build: {
    outDir: 'dist',
    assetsInlineLimit: 2048,
    target: 'es2020',
    // three.js is lazy-loaded as its own chunk (~545 kB raw, ~135 kB gzip)
    chunkSizeWarningLimit: 700,
  },
});
