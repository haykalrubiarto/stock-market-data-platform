import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': process.env.API_URL ?? 'http://localhost:8000' } },
  // West of London a date without a time zone slips to the day before, so test there.
  test: { dir: 'src', environment: 'jsdom', env: { TZ: 'America/New_York' } },
})
