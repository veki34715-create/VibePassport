import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { host: '127.0.0.1' },
  // Prime worker dependencies before the first ZIP so dev mode never reloads mid-analysis.
  optimizeDeps: { include: ['@zip.js/zip.js', 'typescript'] },
});
