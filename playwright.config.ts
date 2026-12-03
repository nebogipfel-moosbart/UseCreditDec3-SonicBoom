import { defineConfig } from '@playwright/test';

// Browser tests run the built app (npm run build) in real Chromium,
// so audio tests use the browser's own OfflineAudioContext.
export default defineConfig({
  testDir: 'tests/browser',
  timeout: 60000,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'off',
  },
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort',
    port: 4173,
    reuseExistingServer: true,
  },
});
