import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import i18n from './i18n-plugin.mjs'

// https://vite.dev/config/
const workspaceRoot = fileURLToPath(new URL('..', import.meta.url))

export default defineConfig({
  plugins: [i18n(), react()],
  optimizeDeps: {
    exclude: ['@contentauth/toolkit'],
  },
  server: {
    port: 3000,
    fs: {
      allow: [workspaceRoot],
    },
    proxy: {
      '/api': {
        target: 'http://localhost:5050',
        changeOrigin: true,
      },
    },
  },
})
