const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests',
  testMatch: 'supabaseTelemetry.spec.js',
  timeout: 120000,
  expect: { timeout: 15000 },
  use: {
    baseURL: 'http://127.0.0.1:3004',
  },
  webServer: {
    command: 'pnpm start --host 127.0.0.1 --port 3004',
    url: 'http://127.0.0.1:3004',
    timeout: 120000,
    reuseExistingServer: true,
  },
});
