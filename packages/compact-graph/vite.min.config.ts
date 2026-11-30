import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

// Standalone minified script for <script src>: exposes `window.CompactGraph`.
// Only the vanilla core is included; Solid is never bundled.
export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    sourcemap: true,
    minify: true,
    lib: {
      entry: fileURLToPath(new URL('./src/index.ts', import.meta.url)),
      name: 'CompactGraph',
      formats: ['iife'],
      fileName: () => 'compact-graph.min.js',
    },
  },
});
