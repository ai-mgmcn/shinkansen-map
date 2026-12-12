import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    // The map library is large and rarely changes: its own file, so an app update does not re-download it.
    rollupOptions: { output: { manualChunks: (id) => (id.includes('node_modules/maplibre-gl') ? 'maplibre' : undefined) } },
    chunkSizeWarningLimit: 1100,
  },
});
