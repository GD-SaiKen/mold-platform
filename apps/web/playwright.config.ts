import { resolve } from 'node:path'
import { defineConfig, devices } from '@playwright/test'
import { loadEnv } from 'vite'

const external = process.env.E2E_BASE_URL
const baseURL = external ?? 'http://127.0.0.1:35173'
const apiURL = 'http://127.0.0.1:33001'
const database = process.env.E2E_DATABASE_URL ?? loadEnv('test', resolve(import.meta.dirname, '../..'), 'E2E_').E2E_DATABASE_URL
if (!external && (!database || !/_browser_test$/.test(new URL(database).pathname))) {
  throw new Error('E2E_DATABASE_URL must identify a dedicated *_browser_test database')
}

export default defineConfig({
  testDir: './e2e',
  timeout: 60000,
  workers: 1,
  use: { baseURL, actionTimeout: 10000, trace: 'retain-on-failure', ignoreHTTPSErrors: process.env.E2E_SELF_SIGNED === '1' },
  projects: [
    { name: 'desktop', use: devices['Desktop Chrome'], testMatch: ['molds.spec.ts', 'legacy-entry.spec.ts', 'maintenance.spec.ts', 'platform-session.spec.ts', 'maintenance-vue.spec.ts', 'maintenance-work.spec.ts'] },
    { name: 'mobile', use: devices['Pixel 7'], testMatch: ['repairs-mobile.spec.ts', 'molds-mobile.spec.ts', 'legacy-entry.spec.ts', 'maintenance.spec.ts', 'platform-session.spec.ts', 'maintenance-vue.spec.ts', 'maintenance-work.spec.ts'] },
  ],
  webServer: external ? undefined : [
    { command: 'node ../api/dist/main.js', url: apiURL + '/api/ready',
      env: { NODE_ENV: 'development', API_HOST: '127.0.0.1', API_PORT: '33001', APP_ORIGIN: baseURL, DATABASE_URL: database! },
      reuseExistingServer: false },
    { command: 'pnpm exec vite --host 127.0.0.1 --port 35173',
      url: baseURL, env: { API_PROXY_TARGET: apiURL }, reuseExistingServer: false },
  ],
})
