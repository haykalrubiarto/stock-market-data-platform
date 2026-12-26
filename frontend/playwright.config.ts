import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  timeout: 300_000, // GitHub's machines draw the city without a graphics card.
  expect: { timeout: 15_000 },
  use: {
    baseURL: process.env.SITE_URL ?? 'http://localhost:5173',
    channel: 'chrome', // The installed Chrome, so there is no browser to download.
    contextOptions: { reducedMotion: 'reduce' }, // The buildings stand still from the start.
    screenshot: 'only-on-failure',
  },
})
