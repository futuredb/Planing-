import { defineConfig, devices } from '@playwright/test'

// Each device resets its own board. Keep tests within a device serial.
const parallel = !!process.env.CI
const url = (port: number) => `http://127.0.0.1:${port}`
const basePort = Number(process.env.FUNBAN_TEST_PORT || 4174)
const ports = [0, 1, 2].map(index => basePort + (parallel ? 2 * index : 0))

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  outputDir: './output/playwright/results',
  fullyParallel: false,
  workers: parallel ? 3 : 1,
  retries: parallel ? 1 : 0,
  reporter: [['list']],
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      workers: 1,
      use: { baseURL: url(ports[0]), ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'tablet',
      workers: 1,
      use: { baseURL: url(ports[1]), ...devices['Desktop Chrome'], viewport: { width: 1024, height: 768 } },
    },
    {
      name: 'mobile',
      workers: 1,
      use: { baseURL: url(ports[2]), ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, isMobile: true },
    },
  ],
  webServer: [...new Set(ports)].map(port => ({
    env: {
      FUNBAN_TEST_PORT: String(port), FUNBAN_TEST_SERVER_PORT: String(port + 1),
      FUNBAN_E2E_TRENDWATCH: '1', FUNBAN_TEST_MCP_TOKEN: 'e2e-only-token',
    },
    command: 'node tests/e2e-server.mjs',
    url: url(port),
    reuseExistingServer: false,
    timeout: 30_000,
  })),
})
