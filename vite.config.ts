import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * public/data/ is the sample pair for local runs and tests. A build for a site that reads a data site (VITE_DATA_URL) leaves it
 * out: the page never reads it there, and a stale copy must not be served next to the real data. public/data-local/ (git-ignored
 * real files for local development) never goes into a build.
 */
function leaveOutLocalData(): Plugin {
  let out: string[] = [];
  return {
    name: 'leave-out-local-data',
    apply: 'build',
    configResolved(c) {
      const dist = resolve(c.root, c.build.outDir);
      out = [resolve(dist, 'data-local'), ...((c.env.VITE_DATA_URL ?? '').trim() ? [resolve(dist, 'data')] : [])];
    },
    async closeBundle() {
      for (const dir of out) await rm(dir, { recursive: true, force: true });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [leaveOutLocalData()],
  build: {
    target: 'es2022',
    // The map library is large and rarely changes: its own file, so an app update does not re-download it.
    rollupOptions: { output: { manualChunks: (id) => (id.includes('node_modules/maplibre-gl') ? 'maplibre' : undefined) } },
    chunkSizeWarningLimit: 1100,
  },
});
