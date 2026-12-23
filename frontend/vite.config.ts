import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
  server: {
    host: '127.0.0.1',
    port: 5000,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      // Avatars are served by the backend's public /files mount. Without
      // this the dev server 404s every avatar image (dev only; in prod the
      // host routes /files to the backend).
      '/files': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
})
