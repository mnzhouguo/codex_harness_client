import { app, BrowserWindow, session } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

const isDev = !!process.env.ELECTRON_RENDERER_URL

function appIconPath(): string | undefined {
  const candidates = [
    join(process.resourcesPath, 'icon.ico'),
    join(app.getAppPath(), 'build/icon.ico'),
    join(__dirname, '../../build/icon.ico'),
    join(process.cwd(), 'build/icon.ico'),
  ]
  return candidates.find((p) => existsSync(p))
}

export function createMainWindow(): BrowserWindow {
  const icon = appIconPath()
  const win = new BrowserWindow({
    width: 1280,
    height: 720,
    title: '企业轻办公',
    ...(icon ? { icon } : {}),
    frame: false,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      backgroundThrottling: false,
    },
  })

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event, url) => {
    const allowed = isDev
      ? url.startsWith(process.env.ELECTRON_RENDERER_URL ?? '')
      : url.startsWith('file:') || url.startsWith('app:')
    if (!allowed) event.preventDefault()
  })

  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === 'media')
  })

  const showWindow = () => {
    if (win.isDestroyed()) return
    if (win.isMinimized()) win.restore()
    win.show()
  }
  win.once('ready-to-show', showWindow)
  win.webContents.once('did-finish-load', showWindow)
  const showTimer = setTimeout(showWindow, 4000)
  win.on('closed', () => clearTimeout(showTimer))

  const loadPage = () => {
    if (isDev && process.env.ELECTRON_RENDERER_URL) return win.loadURL(process.env.ELECTRON_RENDERER_URL)
    return win.loadFile(join(__dirname, '../renderer/index.html'))
  }
  let retried = false
  win.webContents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return
    console.error(`页面加载失败 ${code} ${description} ${url}`)
    if (retried) return
    retried = true
    setTimeout(() => {
      if (!win.isDestroyed()) void loadPage()
    }, 500)
  })
  win.webContents.on('render-process-gone', (_event, details) => {
    console.error(`渲染进程退出 ${details.reason}`)
    if (!win.isDestroyed()) void loadPage()
  })

  void loadPage()

  win.webContents.on('will-attach-webview', (event) => event.preventDefault())
  return win
}
