import { fileURLToPath, URL } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [vue()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api/': process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:3001',
      '/.well-known/oauth-protected-resource/api/mcp': process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:3001',
    },
  },
})
