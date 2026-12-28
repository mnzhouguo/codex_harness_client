import type { ServerResponse } from 'node:http'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import { renderer } from './renderer.config'
import { AppStore } from './src/main/app_store'
import { registerHandlers, type Handler } from './src/main/ipc/handlers'
import { IpcChannels } from './src/shared/ipc'

const mask = '••••••••'

function encode(value: unknown) {
  return JSON.stringify(value, (key, item) =>
    (key === 'apiKey' || key === 'doubaoAsrApiKey') && item ? mask : item,
  )
}

function browserDev(): Plugin {
  const clients = new Set<ServerResponse>()
  const host = `localhost:${Number(process.env.PC_CLIENT_PORT || 5173)}`
  let store: AppStore
  return {
    name: 'workbench-local',
    apply: 'serve',
    transformIndexHtml() {
      return [{ tag: 'script', attrs: { type: 'module', src: '/src/browser.ts' }, injectTo: 'head' }]
    },
    configureServer(server) {
      store = new AppStore({ storeRoot: process.env.PC_CLIENT_STORE_ROOT, protocolPath: resolve('src/assets/prompts/protocol.txt') })
      store.load()
      const handlers = new Map<string, Handler>()
      registerHandlers(store, (channel, handler) => handlers.set(channel, handler))
      store.onChanged = () => {
        if (!clients.size) return
        const data = encode(store.snapshot())
        for (const client of clients) client.write('data: ' + data + '\n\n')
      }
      void store.projects.refresh()

      server.middlewares.use('/__workbench', async (req, res) => {
        const { headers, socket, method, url } = req
        if (!['127.0.0.1', '::1'].includes(socket.remoteAddress ?? '') ||
            headers.host !== host || headers['sec-fetch-site'] !== 'same-origin' ||
            (headers.origin && headers.origin !== 'http://'+host)) {
          res.writeHead(403).end()
          return
        }
        res.setHeader('Cache-Control', 'no-store')
        if (method === 'GET' && url === '/events' && headers.accept === 'text/event-stream') {
          res.writeHead(200, { 'Content-Type': 'text/event-stream' })
          clients.add(res)
          res.on('close', () => clients.delete(res))
          res.write('data: ' + encode(store.snapshot()) + '\n\n')
          return
        }
        const channel = url?.slice(1) ?? ''
        const handler = handlers.get(channel)
        if (method !== 'POST' || !handler || headers['content-type'] !== 'application/json' ||
            headers.origin !== 'http://'+host) {
          res.writeHead(403).end()
          return
        }
        res.setHeader('Content-Type', 'application/json')
        try {
          let body = ''
          req.setEncoding('utf8')
          for await (const chunk of req) {
            body += chunk
            if (channel !== IpcChannels.workRequest && body.length > 8 * 1024 * 1024) throw new Error('请求过大')
          }
          const args = JSON.parse(body)
          if (!Array.isArray(args)) throw new Error('参数无效')
          if (body.length > 14 * 1024 * 1024 && !['asset_create', 'asset_save'].includes(args[0]?.op))
            throw new Error('请求过大')
          if (channel === IpcChannels.settingsSave) {
            const patch = args[0]
            for (const key of ['codexBinaryPath', 'codexHomePath', 'cloudBaseUrl'] as const) {
              if (key in patch && patch[key] !== store.settings[key]) throw new Error('浏览器模式不能修改引擎或服务地址')
            }
          }
          if (channel === IpcChannels.asrPcm && Array.isArray(args[0])) args[0] = Uint8Array.from(args[0])
          res.end(encode((await handler(...args)) ?? null))
        } catch (error) {
          res.writeHead(400).end(encode(error instanceof Error ? error.message : '请求失败'))
        }
      })
    },
    async closeBundle() {
      for (const client of clients) client.end()
      clients.clear()
      await store?.dispose()
    },
  }
}

export default defineConfig({
  ...renderer,
  cacheDir: process.env.PC_CLIENT_PORT ? resolve('node_modules/.vite-'+Number(process.env.PC_CLIENT_PORT)) : undefined,
  root: resolve('src/renderer'),
  plugins: [...renderer.plugins, browserDev()],
  server: {
    host: 'localhost', port: Number(process.env.PC_CLIENT_PORT || 5173), strictPort: true, cors: false,
    headers: { 'X-Frame-Options': 'DENY' },
    fs: { allow: [resolve('src/renderer'), resolve('src/shared'), resolve('src/core'), resolve('node_modules')] },
  },
})
