import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { IpcChannels } from '../../shared/ipc'
import type { AppStore } from '../app_store'
import { readClipboardFiles } from './clipboard_files'
import { registerHandlers, type Handler } from './handlers'

function assertSender(event: Electron.IpcMainInvokeEvent, win: BrowserWindow | null): void {
  if (!win || event.sender !== win.webContents) throw new Error('非法 IPC 来源')
  if (event.senderFrame && event.senderFrame !== win.webContents.mainFrame) {
    throw new Error('非法 IPC 来源')
  }
}

export function registerIpc(store: AppStore, getWindow: () => BrowserWindow | null): void {
  const handle = (channel: string, fn: Handler) => {
    ipcMain.handle(channel, async (event, ...args) => {
      assertSender(event, getWindow())
      return fn(...args)
    })
  }

  registerHandlers(store, handle)
  handle(IpcChannels.fileReveal, (id, path) => {
    const chat = store.chats.requireActive(id)
    if (typeof path !== 'string') throw new Error('参数无效')
    shell.showItemInFolder(store.workspace.resolveWorkspaceFile(chat, path))
  })
  handle(IpcChannels.dialogOpenDirectory, async () => {
    const win = getWindow()
    const result = await dialog.showOpenDialog(win!, { properties: ['openDirectory'] })
    return result.canceled ? null : result.filePaths[0]
  })
  handle(IpcChannels.dialogOpenFile, async () => {
    const win = getWindow()
    const result = await dialog.showOpenDialog(win!, { properties: ['openFile'] })
    return result.canceled ? null : result.filePaths[0]
  })
  handle(IpcChannels.clipboardFiles, () => readClipboardFiles())
  handle(IpcChannels.windowMinimize, () => getWindow()?.minimize())
  handle(IpcChannels.windowMaximize, () => {
    const win = getWindow()
    if (!win) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })
  handle(IpcChannels.windowClose, () => getWindow()?.close())
}
