import { BrowserWindow, session } from 'electron'
import { chooseShare } from './share_picker'
import type { ShareDocument } from './share_documents'
import { randomUUID } from 'node:crypto'

export async function openMeetingWindow(url: string, documents: () => ShareDocument[] = () => []) {
  const origin = new URL(url).origin
  const isolated = session.fromPartition('meeting-' + randomUUID())
  const win = new BrowserWindow({
    title: '视频会议', width: 1180, height: 770, minWidth: 940, minHeight: 640,
    autoHideMenuBar: true, backgroundColor: '#16191e',
    webPreferences: { session: isolated, sandbox: true, contextIsolation: true,
      nodeIntegration: false, backgroundThrottling: false },
  })
  const contents = win.webContents
  const allowed = (permission: string) =>
    ['media', 'display-capture', 'speaker-selection', 'fullscreen', 'clipboard-sanitized-write'].includes(permission)
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', e => e.preventDefault())
  contents.on('will-redirect', e => e.preventDefault())
  isolated.setPermissionCheckHandler((wc, permission, from) =>
    wc === contents && allowed(permission) && from === origin)
  isolated.setPermissionRequestHandler((wc, permission, done, details) => {
    done(wc === contents && allowed(permission) && details.isMainFrame &&
      new URL(contents.getURL()).origin === origin)
  })
  let choosing = false
  isolated.setDisplayMediaRequestHandler(async (req, done) => {
    if (choosing || !req.videoRequested || !req.userGesture || req.frame !== contents.mainFrame ||
        new URL(contents.getURL()).origin !== origin) return done(null)
    choosing = true
    const result = await chooseShare(win, req.audioRequested, documents).catch(() => null)
    choosing = false
    done(!win.isDestroyed() && req.frame === contents.mainFrame ? result : null)
  })
  win.on('closed', () => {
    isolated.setDisplayMediaRequestHandler(null)
    isolated.setPermissionRequestHandler(null)
    isolated.setPermissionCheckHandler(null)
  })
  try { await win.loadURL(url) }
  catch { win.destroy(); throw Error('打开会议窗口失败，请重试') }
}
