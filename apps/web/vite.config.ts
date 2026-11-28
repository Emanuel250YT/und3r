import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const api = process.env.UND3R_API_URL ?? 'http://localhost:4320';
/** Pollar only signs people in on the origins allowed in its dashboard; pick the port to match. */
const port = Number(process.env.UND3R_WEB_PORT ?? 5320);

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('src', import.meta.url)) },
  },
  server: {
    port,
    strictPort: true,
    proxy: {
      '/v1': { target: api, changeOrigin: true },
      '/media': { target: api, changeOrigin: true },
    },
  },
  preview: {
    port,
    proxy: {
      '/v1': { target: api, changeOrigin: true },
      '/media': { target: api, changeOrigin: true },
    },
  },
  build: {
    target: 'es2023',
    chunkSizeWarningLimit: 1200,
  },
});
