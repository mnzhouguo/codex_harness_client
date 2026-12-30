import { BrowserWindow, screen, type DesktopCapturerSource } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import selection from './region.html?raw'
import type { ShareDocument } from './share_documents'

type Crop = { x:number, y:number, w:number, h:number }
type Presentation = { kind:'document'; file:ShareDocument } | { kind:'audio' } |
  { kind:'region'; source:DesktopCapturerSource; smooth:boolean }

export function securePage(win:BrowserWindow) {
  const page = win.webContents
  page.setWindowOpenHandler(() => ({ action:'deny' }))
  page.on('will-navigate', e => e.preventDefault())
  page.on('will-redirect', e => e.preventDefault())
  return page
}

async function selectRegion(parent: BrowserWindow, source: DesktopCapturerSource) {
  const display = screen.getAllDisplays().find(d => String(d.id) === source.display_id)
  if (!display) throw Error('找不到显示器，请刷新')
  const overlay = new BrowserWindow({
    ...display.bounds, show:false, transparent:true, frame:false, resizable:false, hasShadow:false,
    alwaysOnTop:true, skipTaskbar:true, movable:false, enableLargerThanScreen:true,
    webPreferences:{ sandbox:true, contextIsolation:true, nodeIntegration:false, partition:'share-picker' },
  })
  const page = securePage(overlay)
  const close = () => { if (!overlay.isDestroyed()) overlay.destroy() }
  parent.once('closed', close)
  const cancelled = new Promise<null>(resolve => overlay.once('closed', () => resolve(null)))
  try {
    overlay.setBounds(display.bounds)
    await overlay.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(selection))
    overlay.show()
    const crop:Crop|null = await Promise.race([cancelled, page.executeJavaScript('window.selection')])
    return crop && {crop, display}
  } finally {
    parent.removeListener('closed', close)
    close()
  }
}

// The remote page receives a captured tab containing only the presented document or cropped pixels.
export async function presentation(parent:BrowserWindow, input:Presentation) {
  const area = input.kind === 'region' && await selectRegion(parent, input.source)
  if (input.kind === 'region' && !area) return null
  const file = input.kind === 'document' ? await input.file.read() : null
  if (parent.isDestroyed()) return null
  const width = area ? Math.round(area.display.bounds.width * area.crop.w) : 1080
  const height = area ? Math.round(area.display.bounds.height * area.crop.h) : 720
  const doc = input.kind === 'document'
  const view = new BrowserWindow({
    width, height, show:false, frame:doc, skipTaskbar:!doc, autoHideMenuBar:true, backgroundColor:'#191a1d',
    title:doc ? input.file.name + ' · 共享文档' : '会议共享画面',
    webPreferences:{ partition:'presentation-' + randomUUID(), sandbox:true, contextIsolation:true,
      nodeIntegration:false, backgroundThrottling:false, disableDialogs:true },
  })
  const page = securePage(view)
  const close = () => { if (!view.isDestroyed()) view.destroy() }
  parent.once('closed',close)
  const changed = () => { if (area) close() }
  screen.on('display-metrics-changed',changed)
  screen.on('display-removed',changed)
  let timer:NodeJS.Timeout
  const isolated = page.session
  view.once('closed',()=>{
    clearInterval(timer)
    parent.removeListener('closed',close)
    screen.removeListener('display-metrics-changed',changed)
    screen.removeListener('display-removed',changed)
    isolated.setDisplayMediaRequestHandler(null)
  })
  try {
    if (input.kind === 'audio') {
      // getDisplayMedia always requires video. Give it an empty local tab, never a desktop.
      await view.loadURL('data:text/html,<title>Audio</title>')
    } else {
      const dev = process.env.ELECTRON_RENDERER_URL
      if (dev) await view.loadURL(new URL('share.html',dev).href)
      else await view.loadFile(join(__dirname,'../renderer/share.html'))
      if (input.kind === 'document') {
        await page.executeJavaScript('documentView(' + JSON.stringify(input.file.name) + ',' + JSON.stringify(file) + ')')
        view.setTitle(input.file.name + ' · 共享文档')
        view.show()
      } else if (area) {
        let used = false
        isolated.setDisplayMediaRequestHandler((req, done) => {
          if (used || req.frame !== page.mainFrame || req.audioRequested) return done(null)
          used = true
          done({video:input.source})
        })
        await page.executeJavaScript('regionView(' + JSON.stringify(area.crop) + ',' + (input.smooth?30:15) + ')', true)
      }
    }
    // Very short shares can stop before the first isBeingCaptured() sample.
    void parent.webContents.executeJavaScript(
      "new Promise(resolve=>window.addEventListener('meeting-share-end',()=>resolve(true),{once:true}))"
    ).then(close,close)
    let captured = false
    const deadline = Date.now() + 15000
    timer = setInterval(() => {
      if (page.isDestroyed()) return close()
      if (page.isBeingCaptured()) captured = true
      else if (captured || Date.now() > deadline) close()
    }, 350)
    return page.mainFrame
  } catch (e) { close(); throw e }
}
