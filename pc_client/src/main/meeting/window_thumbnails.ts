import koffi from 'koffi'
import type { BrowserWindow, DesktopCapturerSource } from 'electron'

type Tile = { index: number; x: number; y: number; width: number; height: number }

// DWM composites the live source into this local window. No preview pixels go to the meeting.
export function nativeThumbnails(win: BrowserWindow) {
  if (process.platform !== 'win32') return
  const dwm = koffi.load('dwmapi.dll')
  const register = dwm.func('long DwmRegisterThumbnail(uintptr_t dest, uintptr_t src, void *result)')
  const unregister = dwm.func('long DwmUnregisterThumbnail(uintptr_t handle)')
  const update = dwm.func('long DwmUpdateThumbnailProperties(uintptr_t handle, void *props)')
  const size = dwm.func('long DwmQueryThumbnailSourceSize(uintptr_t handle, void *size)')
  const handles = new Map<number, bigint>()
  const hwnd = (buf: Buffer) => buf.length === 8 ? buf.readBigUInt64LE() : BigInt(buf.readUInt32LE())
  const parent = hwnd(win.getNativeWindowHandle())
  const clear = () => {
    for (const handle of handles.values()) unregister(handle)
    handles.clear()
  }
  win.once('closed', clear)
  return {
    clear,
    draw(sources: DesktopCapturerSource[], tiles: Tile[]) {
      clear()
      for (const {index, x, y, width, height} of tiles) {
        const id = /^window:(\d+):/.exec(sources[index]?.id || '')
        if (!id || !width || !height) continue
        const out = Buffer.alloc(8)
        if (register(parent, BigInt(id[1]), out) !== 0) continue
        const handle = hwnd(out)
        const pixels = Buffer.alloc(8)
        const ok = size(handle, pixels) === 0
        const w = pixels.readInt32LE(), h = pixels.readInt32LE(4)
        if (!ok || w <= 0 || h <= 0) { unregister(handle); continue }
        const scale = Math.min(width / w, height / h)
        const left = Math.round(x + (width - w * scale) / 2)
        const top = Math.round(y + (height - h * scale) / 2)
        // DWM_THUMBNAIL_PROPERTIES: destination RECT and fVisible only.
        const props = new Int32Array([0x09, left, top, left + Math.round(w * scale),
          top + Math.round(h * scale), 0, 0, 0, 0, 0, 1, 0])
        if (update(handle, props) === 0) handles.set(index, handle)
        else unregister(handle)
      }
      return Array.from(handles.keys())
    },
  }
}
