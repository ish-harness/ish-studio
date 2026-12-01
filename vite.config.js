import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
const serverUrl = process.env.ISH_SERVER_URL || 'http://127.0.0.1:8080';
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    proxy: {
      '/api': {
        target: serverUrl,
        changeOrigin: true,
      },
    },
  },
  preview: {
    host: '127.0.0.1',
    proxy: {
      '/api': {
        target: serverUrl,
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        entryFileNames: 'studio.js',
        assetFileNames: 'studio.[ext]',
        chunkFileNames: 'chunk-[name].js',
      },
    },
  },
});
