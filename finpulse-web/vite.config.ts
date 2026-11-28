import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

const silenceProxyErrors = (target: string, isTally = false) => ({
  target,
  changeOrigin: true,
  // Tally can take 2-3 minutes for large voucher queries; default proxy timeout is ~30s
  ...(isTally ? { timeout: 180000, proxyTimeout: 180000 } : {}),
  rewrite: isTally ? (p: string) => p.replace(/^\/tally-api/, '') : undefined,
  configure: (proxy: any) => {
    // Remove Vite's default error listener to prevent noisy terminal stacktraces
    proxy.removeAllListeners('error');
    proxy.on('error', (err: any, req: any, res: any) => {
      if (err.code === 'ECONNRESET' || err.message?.includes('ECONNRESET')) return;
      if (err.code === 'ECONNREFUSED' || err.message?.includes('ECONNREFUSED')) {
        if (res && !res.headersSent && typeof res.writeHead === 'function') {
          res.writeHead(503, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            success: false,
            error: isTally
              ? 'Tally is offline or not running on port 9000'
              : 'Backend server is offline or not running on port 3001. Please ensure server.js is running.'
          }));
        }
        return;
      }
      if (!isTally) {
        console.warn('[Proxy Warning] API connection error:', err.message);
      }
    });
  }
});

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  base: "./",
  server: {
    host: process.env.VITE_DEV_HOST || "127.0.0.1",
    port: 8080,
    watch: {
      ignored: [
        "**/dist-electron/**",
        "**/dist/**",
        "**/*.tmp",
        "**/scratch/**",
        "**/downloads/**",
        "**/*.db",
        "**/*.db-journal",
        "**/*.json",
        "**/*.xlsx",
        "**/*.zip",
        "**/*.mp4",
        "**/*.mp3",
        "**/*.wav",
        "**/*.pdf"
      ],
    },
    hmr: {
      overlay: false,
    },
    proxy: {
      '/tally-api': silenceProxyErrors('http://127.0.0.1:9000', true),
      '/api': silenceProxyErrors('http://127.0.0.1:3001'),
      '/sessions': silenceProxyErrors('http://127.0.0.1:3001'),
      '/audit': silenceProxyErrors('http://127.0.0.1:3001'),
      '/ban': silenceProxyErrors('http://127.0.0.1:3001'),
      '/launch-anydesk': silenceProxyErrors('http://127.0.0.1:3001'),
      '/screen': silenceProxyErrors('http://127.0.0.1:3001'),
      '/message': silenceProxyErrors('http://127.0.0.1:3001')
    },
  },
  plugins: [react()],
  optimizeDeps: {
    exclude: ["lovable-tagger", "playwright", "playwright-core"]
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "stream": path.resolve(__dirname, "./src/lib/dummy-stream.ts"),
      // The website runs desktop route files (tds_routes.js) in the browser: stub their node imports.
      // Desktop builds bundle that code too (never run), so the stub applies to every build; no renderer code imports these.
      ...Object.fromEntries(['fs', 'os', 'path', 'crypto'].map((m) => [m, path.resolve(__dirname, './src/lib/webApi/nodeShims.ts')])),
    },
    dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime", "@tanstack/react-query", "@tanstack/query-core"],
  },
  build: {
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks: (id) => {
          // Keep Vite's tiny preload helper out of vendor-pdf, or every page pulls the PDF libs.
          if (id.includes('vite/preload-helper')) return 'preload-helper';
          if (id.includes('node_modules')) {
            if (id.includes('xlsx')) return 'vendor-xlsx';
            if (id.includes('jspdf') || id.includes('html2canvas')) return 'vendor-pdf';
            if (id.includes('lucide-react')) return 'vendor-lucide';
            if (id.includes('@radix-ui') || id.includes('@tanstack')) return 'vendor-ui-query';
          }
        }
      }
    }
  },
}));
