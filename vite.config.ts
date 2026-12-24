import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const serverUrl = process.env.ISH_SERVER_URL || 'http://127.0.0.1:8080';

/**
 * Split large third-party libraries into their own chunks. Route pages are
 * loaded with React.lazy in src/app/router.tsx and become separate chunks too.
 */
function vendorChunk(id: string): string | undefined {
  if (!id.includes('node_modules')) return undefined;
  if (id.includes('@codemirror') || id.includes('@lezer') || id.includes('/codemirror/') || id.includes('@uiw')) {
    return 'vendor-codemirror';
  }
  if (id.includes('/recharts/') || id.includes('/d3-') || id.includes('/victory-') || id.includes('/internmap/') || id.includes('/decimal.js/')) {
    return 'vendor-charts';
  }
  if (
    id.includes('/react-markdown/') ||
    id.includes('/remark') ||
    id.includes('/rehype') ||
    id.includes('/micromark') ||
    id.includes('/mdast') ||
    id.includes('/hast') ||
    id.includes('/unified/') ||
    id.includes('/unist') ||
    id.includes('/vfile/')
  ) {
    return 'vendor-markdown';
  }
  if (id.includes('/@radix-ui/')) return 'vendor-radix';
  if (id.includes('/@tanstack/')) return 'vendor-tanstack';
  if (id.includes('/lucide-react/')) return 'vendor-icons';
  if (
    id.includes('/react/') ||
    id.includes('/react-dom/') ||
    id.includes('/scheduler/') ||
    id.includes('/use-sync-external-store/')
  ) {
    return 'vendor-react';
  }
  // Other dependencies stay with the chunks that import them.
  return undefined;
}

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api': {
        target: serverUrl,
        changeOrigin: true,
      },
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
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
    // The largest third-party chunk (CodeMirror) is split from the app; keep
    // the warning threshold just above it so real regressions still warn.
    chunkSizeWarningLimit: 650,
    rollupOptions: {
      output: {
        entryFileNames: 'studio.js',
        assetFileNames: 'studio.[ext]',
        chunkFileNames: 'chunk-[name].js',
        manualChunks: vendorChunk,
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    testTimeout: 15000,
  },
});
