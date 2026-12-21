import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/live',
  timeout: 300000,
  retries: 0,
  workers: 1,
  fullyParallel: false,
  use: {
    viewport: { width: 1280, height: 720 },
  },
})
