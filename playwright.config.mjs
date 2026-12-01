import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/browser',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 30000,
  use: {
    baseURL: 'http://127.0.0.1:8791',
    browserName: 'chromium',
    launchOptions: { ...(process.env.CLY_CHROMIUM_PATH ? { executablePath: process.env.CLY_CHROMIUM_PATH } : {}), args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--no-sandbox'] },
    permissions: ['microphone'],
    viewport: { width: 1440, height: 1000 },
  },
  webServer: {
    command: 'node tests/browser-server.mjs',
    url: 'http://127.0.0.1:8791/api/cly/health',
    reuseExistingServer: false,
    timeout: 15000,
  },
})
