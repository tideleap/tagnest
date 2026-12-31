import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { execSync } from 'node:child_process';
import { fileURLToPath, URL } from 'node:url';
import { APP_VERSION, BUILD_VERSION } from './shared/build';

/**
 * Build identity baked into the bundle so the About panel can show the exact
 * version / build marker / commit that produced the assets it is rendering,
 * and compare them with what `/api/health` reports for the live deployment.
 *
 * `APP_VERSION` and `BUILD_VERSION` come from `shared/build.ts` (the same
 * module the Pages Functions runtime imports), so the two sides can never
 * disagree about what a given build is called. CI sets GITHUB_SHA to the
 * commit being deployed; locally we fall back to git HEAD (and to an empty
 * string when git is unavailable, e.g. a tarball build).
 */
function buildCommit(): string {
  const fromCi = process.env.GITHUB_SHA?.trim() ?? '';
  if (fromCi) return fromCi;
  try {
    return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return '';
  }
}

const commit = buildCommit();

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
    __APP_BUILD__: JSON.stringify(BUILD_VERSION),
    __APP_COMMIT__: JSON.stringify(commit),
  },
  plugins: [react(), tailwindcss()],

  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
    },
  },

  server: {
    port: 5173,
    // `wrangler pages dev` serves the API on 8788 during local development.
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8788',
        changeOrigin: true,
      },
    },
  },

  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 700,
    // Some sandboxed/managed environments block the recursive unlink Vite uses
    // to clear the output directory, which fails the build for no good reason.
    // TN_KEEP_DIST=1 skips the wipe; CI leaves it unset and gets a clean dir.
    emptyOutDir: process.env.TN_KEEP_DIST !== '1',
    rollupOptions: {
      output: {
        // Keep the initial payload small: React and the data layer change far
        // less often than app code, so they get their own long-lived chunks.
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'vendor-react';
          if (id.includes('@tanstack')) return 'vendor-query';
          if (id.includes('lucide-react')) return 'vendor-icons';
        },
      },
    },
  },

  test: {
    environment: 'happy-dom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    css: false,
  },
});
