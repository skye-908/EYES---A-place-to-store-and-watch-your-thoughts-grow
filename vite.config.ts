import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
const appCsp = (JSON.parse(readFileSync(new URL('./src-tauri/tauri.conf.json', import.meta.url), 'utf8')) as { app: { security: { csp: string } } }).app.security.csp;

// Tauri expects a fixed port in dev and serves the built files from dist/.
const host = process.env.TAURI_DEV_HOST;

/** Fontsource and KaTeX list .woff (and .ttf) next to .woff2; every WebView we
 *  target reads woff2, so drop the other copies instead of shipping fonts twice. */
const woff2Only = (): Plugin => ({
  name: 'woff2-only',
  enforce: 'pre',
  transform(code, id) {
    if (!(id.includes('@fontsource') || id.includes('katex')) || !id.endsWith('.css')) return;
    return code.replace(/,\s*url\([^)]*\.(woff|ttf)\)\s*format\((['"])(woff|truetype)\2\)/g, '');
  },
});

export default defineConfig({
  plugins: [react(), woff2Only()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: 'ws', host, port: 1421 } : undefined,
    watch: { ignored: ['**/src-tauri/**'] },
  },
  // The preview (what the end-to-end tests run) uses the apps' content security
  // policy, so something the Windows / Android apps would block fails the tests too.
  preview: {
    headers: { 'Content-Security-Policy': appCsp },
  },
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  base: './',
  build: {
    target: 'es2022',
    sourcemap: false,
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
  },
});
