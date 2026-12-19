import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { 共享校验模块 } from '../../scripts/shared-validation-plugin.mjs'
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [共享校验模块(), react()],
  define: { __APP_VERSION__: JSON.stringify('ribbon-width'), __SEAL_PLATFORM__: JSON.stringify('desktop') },
  server: { host: '127.0.0.1', fs: { allow: ['../..'] } },
  logLevel: 'error',
})
