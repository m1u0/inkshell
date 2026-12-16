import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  // Every test has its own app and its own data folder.
  fullyParallel: true,
  workers: 4,
  timeout: 60_000,
  reporter: 'list'
})
