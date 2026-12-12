import { defineConfig, devices } from '@playwright/test'

/** Another port with E2E_PORT (two checkouts testing at once); a server already running is reused only with E2E_REUSE=1. */
const PORT = Number(process.env.E2E_PORT ?? 4174)

/**
 * End-to-end tests: a real browser (phone-sized Chromium) drives the app against a fake backend (e2e/mockApi.ts)
 * whose answers follow the admin API contract. They run in CI on every pull request.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    ...devices['Pixel 7'],
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    timezoneId: 'Asia/Kolkata',
  },
  webServer: {
    command: `npx vite build --mode e2e && npx vite preview --mode e2e --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: process.env.E2E_REUSE === '1',
    timeout: 120_000,
  },
})
