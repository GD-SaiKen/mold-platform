import { fileURLToPath, URL } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig, type Connect, type Plugin } from 'vite'

const htmlEntry: Connect.NextHandleFunction = (req, _res, next) => {
  if (req.url && (req.method === 'GET' || req.method === 'HEAD') && req.headers.accept?.includes('text/html')) {
    const url = new URL(req.url, 'http://localhost')
    if (url.pathname === '/repair' || url.pathname === '/repair/') {
      req.url = '/repair.html' + url.search
    } else if (url.pathname !== '/' && !url.pathname.startsWith('/api/') && !url.pathname.includes('.')) {
      req.url = '/workspace.html' + url.search
    }
  }
  next()
}

const pageEntries: Plugin = {
  name: 'mold-platform-page-entries',
  configureServer(server) { server.middlewares.use(htmlEntry) },
  configurePreviewServer(server) { server.middlewares.use(htmlEntry) },
}

export default defineConfig({
  plugins: [vue(), pageEntries],
  build: {
    rollupOptions: {
      input: ['index.html', 'repair.html', 'workspace.html'].map((file) => fileURLToPath(new URL(file, import.meta.url))),
    },
  },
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
