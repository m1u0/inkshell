import { defineConfig } from '@playwright/test'
// The first use after an install downloads Electron. Do it here, before several tests at once open a half-written copy.
import 'electron'

export default defineConfig({
  testDir: 'tests/e2e',
  // Every test has its own app and its own data folder.
  fullyParallel: true,
  workers: 4,
  timeout: 60_000,
  reporter: 'list'
})
