import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
const appCsp = (JSON.parse(readFileSync(new URL('./src-tauri/tauri.conf.json', import.meta.url), 'utf8')) as { app: { security: { csp: string } } }).app.security.csp;

// Tauri expects a fixed port in dev and serves the built files from dist/.
const host = process.env.TAURI_DEV_HOST;

/** EYES's own Google sign-in (docs/google-drive-sync.md), from the build's environment
 *  and never from the source; without it, users fill in a client of their own. */
function googleClient(): { clientId: string; clientSecret: string } | null {
  const clientId = (process.env.EYES_GOOGLE_CLIENT_ID ?? '').trim();
  const clientSecret = (process.env.EYES_GOOGLE_CLIENT_SECRET ?? '').trim();
  if (!clientId && !clientSecret) return null;
  // A wrong one would only show when somebody signs in: stop the build instead (without printing it).
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId)) throw new Error('EYES_GOOGLE_CLIENT_ID is missing or is not a client ID (….apps.googleusercontent.com).');
  if (!/^[\w-]{8,}$/.test(clientSecret)) throw new Error('EYES_GOOGLE_CLIENT_SECRET is missing or is not a client secret.');
  return { clientId, clientSecret };
}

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
  define: { __APP_VERSION__: JSON.stringify(version), __GOOGLE_CLIENT__: JSON.stringify(googleClient()) },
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
    // The app, and on the desktop the windows of the 桌寵 and of 快速記錄.
    rolldownOptions: { input: ['index.html', 'pet.html', 'quick.html'] },
  },
  test: {
    // (Read as they are by tests/styles.test.ts; empty otherwise.)
    css: { include: [/\.css\?raw/] },
    environment: 'jsdom',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
  },
});
