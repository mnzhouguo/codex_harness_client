import { app, BrowserWindow, session, shell } from 'electron'
import { config } from '../core/client_config'
import dialogStyles from '../shared/dialog.css?raw'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

const rendererUrl = process.env.ELECTRON_RENDERER_URL

function appIconPath(): string | undefined {
  const candidates = [
    join(process.resourcesPath, 'icon.ico'),
    join(app.getAppPath(), 'build/icon.ico'),
    join(__dirname, '../../build/icon.ico'),
    join(process.cwd(), 'build/icon.ico'),
  ]
  return candidates.find((p) => existsSync(p))
}

export function createMainWindow(startupError?: string): BrowserWindow {
  const icon = appIconPath()
  const win = new BrowserWindow({
    width: 1280,
    height: 720,
    title: '企业 AI 空间',
    ...(icon ? { icon } : {}),
    frame: false,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      disableDialogs: true,
      webSecurity: true,
      backgroundThrottling: false,
    },
  })

  let recovering = false
  const connectors = new URL('/agent/connectors', config.team.baseUrl).href
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url === connectors) void shell.openExternal(connectors)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (recovering) {
      event.preventDefault()
      if (url === 'app:quit') win.close()
      if (url === 'app:retry' && startupError === undefined) void loadPage()
      return
    }
    const allowed = rendererUrl
      ? new URL(url).origin === new URL(rendererUrl).origin
      : url.startsWith('file:') || url.startsWith('app:')
    if (!allowed) event.preventDefault()
  })

  session.defaultSession.setPermissionCheckHandler((wc, permission) =>
    permission === 'media' || (['notifications','fullscreen'].includes(permission) && wc === win.webContents))
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    callback(permission === 'media' || (['notifications','fullscreen'].includes(permission) && wc === win.webContents && details.isMainFrame))
  })

  win.once('ready-to-show', () => win.show())

  // 工作台尚未加载时也使用与渲染进程相同的弹窗样式。恢复页不运行脚本。
  const recover = async (title: string, detail: string) => {
    recovering = true
    const safe = detail.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
      <style>*{box-sizing:border-box}body{background:#f7f7f7;font:14px "Microsoft YaHei",sans-serif}${dialogStyles}</style>
      <div class="dialog-mask"></div><main class="ui-dialog">
      <div class="ui-head"><h2>${title}</h2></div>
      <div class="ui-form"><p class="ui-message">${safe}</p><footer>
      <a href="app:quit">退出</a>${startupError === undefined ? '<a class="ink-btn" href="app:retry">重新加载</a>' : ''}
      </footer></div></main></html>`
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
    if (!win.isDestroyed()) win.show()
  }
  const loadPage = async () => {
    if (startupError !== undefined) return recover('无法读取工作台数据', startupError)
    recovering = false
    try {
      if (rendererUrl) await win.loadURL(rendererUrl)
      else await win.loadFile(join(__dirname, '../renderer/index.html'))
    } catch (err) {
      if (win.isDestroyed()) return
      console.error('工作台加载失败', err)
      await recover(
        '无法加载工作台',
        rendererUrl ? '请检查本机页面开发服务是否正常运行。' : '请检查应用文件是否完整。',
      )
    }
  }
  win.webContents.on('render-process-gone', (_event, details) => {
    console.error(`渲染进程退出 ${details.reason}`)
    if (!win.isDestroyed()) void loadPage()
  })

  void loadPage()

  win.webContents.on('will-attach-webview', (event) => event.preventDefault())
  return win
}
