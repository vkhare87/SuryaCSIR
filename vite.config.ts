import { existsSync, readFileSync } from 'node:fs'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

process.env.VITEST_SKIP_INSTALL_CHECKS ??= '1'

// Practice site (`npm run practice`): the app and the local Supabase on one https address, so a
// phone on the same Wi-Fi can use it. Browsers give crypto.randomUUID/subtle only to https pages.
const CERT = 'dist-practice-cert'
const practiceProxy = Object.fromEntries(
  ['/auth/v1', '/rest/v1', '/storage/v1'].map((path) => [path, 'http://127.0.0.1:54321']),
)

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
  ],
  server: {
    port: process.env.PORT ? parseInt(process.env.PORT) : 5173,
    strictPort: !!process.env.PORT,
    proxy: mode === 'practice' ? practiceProxy : undefined,
  },
  preview: mode === 'practice' ? {
    host: true,
    port: 5181,
    strictPort: true,
    proxy: practiceProxy,
    https: existsSync(`${CERT}/surya.key`)
      ? { key: readFileSync(`${CERT}/surya.key`), cert: readFileSync(`${CERT}/surya.crt`) }
      : undefined,
  } : undefined,
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
  },
}))
