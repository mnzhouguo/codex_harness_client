import koffi from 'koffi'

export function readClipboardFiles(): string[] {
  if (process.platform !== 'win32') return []
  try {
    const user32 = koffi.load('user32.dll')
    const shell32 = koffi.load('shell32.dll')
    const IsClipboardFormatAvailable = user32.func('bool IsClipboardFormatAvailable(uint format)')
    const OpenClipboard = user32.func('bool OpenClipboard(void *hwnd)')
    const CloseClipboard = user32.func('bool CloseClipboard()')
    const GetClipboardData = user32.func('void *GetClipboardData(uint format)')
    const DragQueryFileW = shell32.func(
      'uint DragQueryFileW(void *hDrop, uint iFile, void *lpszFile, uint cch)',
    )
    if (!IsClipboardFormatAvailable(15) || !OpenClipboard(null)) return []
    try {
      const handle = GetClipboardData(15)
      if (!handle) return []
      const count = DragQueryFileW(handle, 0xffffffff, null, 0)
      const files: string[] = []
      for (let i = 0; i < count; i++) {
        const buf = Buffer.alloc(520 * 2)
        DragQueryFileW(handle, i, buf, 520)
        const path = buf.toString('utf16le').replace(/\0.*$/, '')
        if (path) files.push(path)
      }
      return files
    } finally {
      CloseClipboard()
    }
  } catch {
    return []
  }
}
