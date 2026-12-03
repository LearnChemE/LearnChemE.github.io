import { fileURLToPath, URL } from 'node:url';
import solid from '@solidjs/vite-plugin';
import { defineConfig } from 'vitest/config';

const src = (file: string) => fileURLToPath(new URL(`./src/${file}`, import.meta.url));

// Dev server for the demo. The root is the project folder so demo/cdn.html can
// load the built /dist/compact-graph.min.js the same way a plain page would.
export default defineConfig({
  plugins: [solid()],
  resolve: {
    // The demo imports the package by name, served from source for instant HMR.
    alias: [
      { find: /^compact-graph$/, replacement: src('index.ts') },
      { find: /^compact-graph\/solid$/, replacement: src('solid.ts') },
    ],
  },
  server: {
    port: 5173,
    open: '/demo/',
  },
  build: {
    outDir: 'dist-demo',
    emptyOutDir: true,
    rollupOptions: {
      input: fileURLToPath(new URL('./demo/index.html', import.meta.url)),
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
