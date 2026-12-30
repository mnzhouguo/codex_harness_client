import { BrowserWindow, desktopCapturer, dialog, type DesktopCapturerSource, type Streams } from 'electron'
import picker from './share_picker.html?raw'
import { nativeThumbnails } from './window_thumbnails'
import { presentation, securePage } from './presentation'
import { formats, localDocument, type ShareDocument } from './share_documents'

type Choice = { kind:'region'|'audio'|'document'|'window'|'desktop'|'camera', index:number,
  sound:boolean, smooth:boolean, pip:boolean, stereo:boolean } | 'board' | 'refresh' | 'import' | null

function preview(source: DesktopCapturerSource, index: number) {
  const icon = source.appIcon
  return { index, name: source.name, desktop: source.id.startsWith('screen:'), image:'',
    icon: !icon || icon.isEmpty() ? '' : icon.resize({ width: 32, height: 32 }).toDataURL() }
}

async function previews(page: Electron.WebContents, sources: DesktopCapturerSource[], round: number) {
  const frames = await desktopCapturer.getSources({
    types: ['screen', 'window'], thumbnailSize: { width: 320, height: 190 },
  })
  if (page.isDestroyed()) return
  const byId = new Map(frames.map(item => [item.id, item]))
  const images = sources.map(source => {
    const frame = byId.get(source.id)
    if (!frame || frame.name !== source.name || frame.thumbnail.isEmpty()) return ''
    return frame.thumbnail.toDataURL()
  })
  await page.executeJavaScript('updatePreviews(' + round + ',' + JSON.stringify(images) + ')')
}

const enumerate = (icons = false) => desktopCapturer.getSources({
  types:['screen','window'], thumbnailSize:{width:0,height:0}, fetchWindowIcons:icons,
})

// Keep identities, filenames and previews out of the meeting site's renderer.
export async function chooseShare(parent:BrowserWindow, audioRequested:boolean,
  project:()=>ShareDocument[]):Promise<Streams|null> {
  const win = new BrowserWindow({
    parent, modal:true, frame:false, resizable:false, show:false, title:'选择共享内容',
    width:758, height:590, backgroundColor:'#303030',
    webPreferences:{partition:'share-picker', sandbox:true, contextIsolation:true, nodeIntegration:false},
  })
  const page = securePage(win)
  const closed = new Promise<null>(resolve => {
    win.once('closed', () => resolve(null))
    page.once('render-process-gone', () => resolve(null))
  })
  const report = async (detail:object) => {
    if (!parent.isDestroyed())
      await parent.webContents.executeJavaScript(
        'window.dispatchEvent(new CustomEvent("meeting-share-choice",{detail:' + JSON.stringify(detail) + '}))')
  }
  try {
    const sound = audioRequested && process.platform === 'win32' &&
      await parent.webContents.executeJavaScript('navigator.mediaDevices.getSupportedConstraints().restrictOwnAudio === true')
    const devices = await parent.webContents.executeJavaScript(
      "navigator.mediaDevices.enumerateDevices().then(ds=>ds.filter(d=>d.kind==='videoinput').map(d=>d.label))")
    const camera = await parent.webContents.executeJavaScript('!!document.querySelector("[data-action=camera][aria-pressed=true]")')
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(picker))
    win.show()
    const excluded = new Set([parent.getMediaSourceId(), win.getMediaSourceId()])
    const imported:ShareDocument[] = []
    let sources:DesktopCapturerSource[] = []
    let round = 0
    const live = async () => {
      const dwm = nativeThumbnails(win)
      if (!dwm) return
      while (!win.isDestroyed()) {
        const layout = await page.executeJavaScript('nextLayout()')
        if (win.isDestroyed()) return
        if (layout.round === round) {
          const ids = dwm.draw(sources, layout.tiles)
          await page.executeJavaScript('markLive(' + JSON.stringify(ids) + ')')
        } else dwm.clear()
      }
    }
    void live().catch(() => {}) // Chromium previews still work when native composition is unavailable.
    let selected = -1
    for (;;) {
      round++
      sources = (await enumerate(true)).filter(s => !excluded.has(s.id))
      if (win.isDestroyed()) return null
      const files = [...imported,...project()]
      const data = {items:sources.map(preview), sound, camera, devices, round, selected,
        files:files.map(({name,source}) => ({name,source}))}
      const result = page.executeJavaScript('choose(' + JSON.stringify(data) + ')')
      void previews(page,sources,round).catch(() => {})
      const choice:Choice = await Promise.race([closed,result])
      selected = -1
      if (choice === 'refresh') continue
      if (choice === 'import') {
        const picked = await dialog.showOpenDialog(win,{title:'导入共享文档', properties:['openFile'],
          filters:[{name:'可共享文档',extensions:formats}]})
        if (picked.filePaths.length) {
          imported.unshift(localDocument(picked.filePaths[0]))
          selected = 0
        }
        continue
      }
      if (!choice || choice === 'board') {
        await report({kind:choice || 'cancel'})
        return null
      }
      if (win.isDestroyed() || parent.isDestroyed()) return null
      const {kind,index,smooth,pip,stereo} = choice
      const audio = sound && (choice.sound || kind === 'audio')
      if (kind === 'audio' && !audio) return null
      win.hide()
      let video:Streams['video'] | null
      if (kind === 'document') {
        video = await presentation(parent, {kind,file:files[index]})
      } else if (kind === 'audio') {
        video = await presentation(parent,{kind})
      } else if (kind === 'camera') {
        await report({kind,index})
        return null
      } else {
        const target = sources[index]
        const available = await enumerate()
        if (!target || !available.some(s => s.id === target.id && s.name === target.name)) {
          await report({kind:'missing'})
          return null
        }
        video = kind === 'region' ? await presentation(parent,{kind,source:target,smooth}) : target
      }
      if (!video) { await report({kind:'cancel'}); return null }
      await report({kind, smooth, sound:audio, pip:camera && pip, stereo})
      return audio ? {video,audio:'loopback'} : {video}
    }
  } catch {
    await report({kind:'failed'})
    return null
  } finally {
    if (!win.isDestroyed()) win.destroy()
  }
}
