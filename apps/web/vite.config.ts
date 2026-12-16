import { fileURLToPath, URL } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig, type Connect, type Plugin, type ProxyOptions } from 'vite'

/* 上游 API 未就绪（dev 启动竞态、nest --watch 重启窗口）时，Vite 自带的代理错误兜底只回
   `500 + text/plain + 空 body`，前端只能显示「请求失败 500」。这里在 configure 里先挂监听，回仓库
   统一失败信封（msg/message 与 apps/api/src/common/http/http-exception.filter.ts 的 503 映射一致）；
   Vite 在 configure 之后才挂自己的 error 监听，本监听先写完响应，Vite 的 writeHead(500) 会被跳过。 */
function apiProxy(target: string): ProxyOptions {
  return {
    target,
    changeOrigin: true,
    configure: (proxy) => {
      proxy.on('error', (_err, _req, res) => {
        /* error 事件的 res 是 ServerResponse | Socket：WebSocket 升级失败时是 Socket，交给 Vite 兜底收尾 */
        if (!res || !('writeHead' in res) || res.headersSent || res.writableEnded) return
        res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' })
          .end(JSON.stringify({ code: 503, data: null, msg: 'service_unavailable', message: '服务暂未就绪' }))
      })
    },
  }
}

const htmlEntry: Connect.NextHandleFunction = (req, _res, next) => {
  if (req.url && (req.method === 'GET' || req.method === 'HEAD')) {
    const url = new URL(req.url, 'http://localhost')
    if (['/repair', '/repair/', '/repair.html'].includes(url.pathname)) {
      req.url = '/maintenance/maintenance.html' + url.search
    } else if (req.headers.accept?.includes('text/html') && url.pathname !== '/' &&
      !url.pathname.startsWith('/api/') && !url.pathname.includes('.')) {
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
      input: ['index.html', 'repair-tracker.html', 'workspace.html'].map((file) => fileURLToPath(new URL(file, import.meta.url))),
    },
  },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api/': apiProxy(process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:3001'),
      '/.well-known/oauth-protected-resource/api/mcp': apiProxy(process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:3001'),
    },
  },
})
