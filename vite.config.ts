import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    host: '127.0.0.1', port: 5173, strictPort: true,
    allowedHosts: ['terminal.local'],
    proxy: { '/api/cly': { target: 'http://127.0.0.1:8787', changeOrigin: true, ws: true } },
  },
  build: { sourcemap: false, target: 'es2022' },
})
