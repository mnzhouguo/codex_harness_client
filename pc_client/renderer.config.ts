import { cpSync, existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const pdfAssetDirs = ['cmaps', 'standard_fonts', 'wasm']
const pdfSource = resolve('node_modules/pdfjs-dist')

function pdfAssets() {
  return {
    name: 'pdfjs-assets',
    configureServer(server: { middlewares: { use: (path: string, handler: (req: { url?: string }, res: { setHeader: (name: string, value: string) => void; end: (body?: Buffer | string) => void; statusCode: number }) => void) => void } }) {
      server.middlewares.use('/pdfjs', (req, res) => {
        const relative = decodeURIComponent((req.url ?? '').split('?')[0]).replace(/^\/+/, '')
        const file = resolve(pdfSource, relative)
        if (!file.startsWith(pdfSource) || !pdfAssetDirs.some((dir) => relative.startsWith(`${dir}/`)) || !existsSync(file)) {
          res.statusCode = 404
          res.end()
          return
        }
        res.setHeader('Content-Type', 'application/octet-stream')
        res.end(readFileSync(file))
      })
    },
    closeBundle() {
      const target = resolve('out/renderer/pdfjs')
      for (const dir of pdfAssetDirs) cpSync(join(pdfSource, dir), join(target, dir), { recursive: true })
    },
  }
}

export const renderer = {
  build: { rollupOptions: { input: { index: resolve('src/renderer/index.html'), share: resolve('src/renderer/share.html') } } },
  worker: { format: 'es' as const },
  resolve: {
    alias: {
      '@': resolve('src/renderer/src'),
      '@shared': resolve('src/shared'),
      '@core': resolve('src/core'),
    },
  },
  plugins: [react(), tailwindcss(), pdfAssets()],
  optimizeDeps: {
    include: ['utif', 'pako', 'fflate', 'fast-png', '@chenglou/pretext'],
  },
}
