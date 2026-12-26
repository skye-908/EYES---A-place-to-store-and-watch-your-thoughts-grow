import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  fullyParallel: true,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'off',
    // The app follows the system language: the tests read the Chinese interface.
    locale: 'zh-TW',
  },
  webServer: {
    command: 'npm run build && npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    // A made-up Google client, as release builds have one. (Build with the same values when starting the preview by hand.)
    env: { EYES_GOOGLE_CLIENT_ID: 'e2e-built-in.apps.googleusercontent.com', EYES_GOOGLE_CLIENT_SECRET: 'e2e-made-up' },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 860 } } },
    { name: 'android', use: { ...devices['Pixel 7'] } },
  ],
});
