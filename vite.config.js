import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { host: '0.0.0.0', allowedHosts: true },
  build: {
    target: 'es2022', assetsInlineLimit: 4096, chunkSizeWarningLimit: 650,
    // Keep the stable graphics engine cacheable when river content changes.
    rollupOptions: { output: { manualChunks(id) { if (id.includes('/node_modules/three/')) return 'three'; } } },
  },
});
