import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { realpathSync, writeFileSync } from 'node:fs'
import { IpcChannels } from '../shared/ipc'
import type { AppStore } from './app_store'
import { FileOpenResolver } from '../core/file_citation'
import { DoubaoAsrClient } from './doubao_asr_client'
import { readClipboardFiles } from './clipboard_files'

const asr = new DoubaoAsrClient()

function assertSender(event: Electron.IpcMainInvokeEvent, win: BrowserWindow | null): void {
  if (!win || event.sender !== win.webContents) throw new Error('非法 IPC 来源')
  if (event.senderFrame && event.senderFrame !== win.webContents.mainFrame) {
    throw new Error('非法 IPC 来源')
  }
}

export function registerIpc(store: AppStore, getWindow: () => BrowserWindow | null): void {
  const handle = (channel: string, fn: (event: Electron.IpcMainInvokeEvent, ...args: unknown[]) => unknown) => {
    ipcMain.handle(channel, async (event, ...args) => {
      assertSender(event, getWindow())
      return fn(event, ...args)
    })
  }

  handle(IpcChannels.stateGet, () => store.snapshot())
  handle(IpcChannels.conversationCreate, () => {
    store.createConversation()
    return store.snapshot()
  })
  handle(IpcChannels.conversationSelect, (_e, id) => {
    if (typeof id !== 'string') throw new Error('参数无效')
    store.selectConversation(id)
    return store.snapshot()
  })
  handle(IpcChannels.conversationSend, async (_e, text, files) => {
    if (typeof text !== 'string') throw new Error('参数无效')
    if (files != null && (!Array.isArray(files) || files.some((p) => typeof p !== 'string'))) {
      throw new Error('参数无效')
    }
    await store.sendUserMessage(text, (files as string[] | undefined) ?? [])
    return store.snapshot()
  })
  handle(IpcChannels.conversationStop, async () => {
    await store.stopTurn()
    return store.snapshot()
  })
  handle(IpcChannels.conversationSteer, async (_e, text, files) => {
    if (typeof text !== 'string') throw new Error('参数无效')
    if (files != null && (!Array.isArray(files) || files.some((p) => typeof p !== 'string'))) {
      throw new Error('参数无效')
    }
    await store.sendUserMessage(text, (files as string[] | undefined) ?? [])
    return store.snapshot()
  })
  handle(IpcChannels.promptAnswer, (_e, result) => {
    if (!result || typeof result !== 'object') throw new Error('参数无效')
    store.answerPrompt(result as Record<string, unknown>)
    return store.snapshot()
  })
  handle(IpcChannels.fileRead, (_e, path, encoding) => {
    if (typeof path !== 'string') throw new Error('参数无效')
    return encoding === 'base64' ? store.readWorkspaceFileBase64(path) : store.readWorkspaceFile(path)
  })
  handle(IpcChannels.fileOpen, (_e, path, line) => {
    if (typeof path !== 'string') throw new Error('参数无效')
    store.openWorkspaceFile(path, typeof line === 'number' ? line : undefined)
    return store.snapshot()
  })
  handle(IpcChannels.fileSave, (_e, path, contents) => {
    if (typeof path !== 'string' || typeof contents !== 'string') throw new Error('参数无效')
    const resolver = new FileOpenResolver(store.cwdOf(store.active()))
    const resolved = resolver.resolve(path, (p) => {
      try {
        return realpathSync(p)
      } catch {
        return p
      }
    })
    if (!resolved) throw new Error('路径超出工作目录')
    writeFileSync(resolved, contents, 'utf8')
    return true
  })
  handle(IpcChannels.fileReveal, async (_e, path) => {
    if (typeof path !== 'string') throw new Error('参数无效')
    const resolver = new FileOpenResolver(store.cwdOf(store.active()))
    const resolved = resolver.resolve(path)
    if (!resolved) throw new Error('路径超出工作目录')
    shell.showItemInFolder(resolved)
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
  handle(IpcChannels.settingsGet, () => store.snapshot())
  handle(IpcChannels.runtimeStop, async () => {
    await store.stopRuntime()
    return store.snapshot()
  })
  handle(IpcChannels.settingsSave, async (_e, patch) => {
    if (!patch || typeof patch !== 'object') throw new Error('参数无效')
    const data = patch as Record<string, unknown>
    if (typeof data.workDirectory === 'string') {
      store.workDirectory = data.workDirectory
      const conv = store.active()
      if (conv) conv.cwd = data.workDirectory
    }
    if (typeof data.selectGroup === 'string') store.selectGroup(data.selectGroup)
    if (typeof data.addLocalFolderGroup === 'string') store.addLocalFolderGroup(data.addLocalFolderGroup)
    if (data.createGroup && typeof data.createGroup === 'object') {
      const group = data.createGroup as { name?: unknown; parent?: unknown }
      store.createGroup(typeof group.name === 'string' ? group.name : '', typeof group.parent === 'string' ? group.parent : '')
    }
    if (typeof data.codexBinaryPath === 'string') store.codexBinaryPath = data.codexBinaryPath
    if (typeof data.codexHomePath === 'string') store.codexHomePath = data.codexHomePath
    if (typeof data.narLibraryPath === 'string') store.narLibraryPath = data.narLibraryPath
    if (typeof data.doubaoAsrApiKey === 'string') store.doubaoAsrApiKey = data.doubaoAsrApiKey
    if (typeof data.autoStartRuntime === 'boolean') store.autoStartRuntime = data.autoStartRuntime
    if (typeof data.documentWidth === 'number') store.documentWidth = data.documentWidth
    if (data.consumeComposerDraft === true) store.composerDraft = ''
    if (typeof data.chipExpertEmployeeId === 'string') store.chipExpertEmployeeId = data.chipExpertEmployeeId.trim()
    if (typeof data.deviceCliPath === 'string') store.deviceCliPath = data.deviceCliPath.trim()
    if (typeof data.ohRootPath === 'string') store.ohRootPath = data.ohRootPath.trim()
    if (typeof data.cloudBaseUrl === 'string') store.cloudBaseUrl = data.cloudBaseUrl
    if (typeof data.cloudWorkspaceId === 'number') store.cloudWorkspaceId = data.cloudWorkspaceId
    store.persist()
    if (data.reloadRuntime === true) await store.startRuntime()
    else store.emit()
    return store.snapshot()
  })
  handle(IpcChannels.clipboardFiles, () => readClipboardFiles())
  handle(IpcChannels.asrStart, (_e, apiKey) => {
    if (typeof apiKey !== 'string') throw new Error('参数无效')
    asr.start(apiKey)
  })
  handle(IpcChannels.asrPcm, (_e, pcm) => {
    if (!(pcm instanceof Uint8Array) && !Buffer.isBuffer(pcm)) throw new Error('参数无效')
    asr.sendPcm(Buffer.from(pcm as Uint8Array))
  })
  handle(IpcChannels.asrStop, () => asr.stop())
  handle(IpcChannels.workList, async () => store.refreshWork())
  handle(IpcChannels.workRequest, async (_e, body) => {
    if (!body || typeof body !== 'object') throw new Error('参数无效')
    return store.requestWork(body as Record<string, unknown>)
  })
  handle(IpcChannels.brainstormList, () => store.snapshot())
  handle(IpcChannels.brainstormSelect, (_e, id) => {
    if (id != null && typeof id !== 'string') throw new Error('参数无效')
    store.selectBrainstorm(typeof id === 'string' ? id : null)
    return store.snapshot()
  })
  handle(IpcChannels.modelSelect, (_e, model) => {
    if (typeof model !== 'string') throw new Error('参数无效')
    store.selectModel(model)
    return store.snapshot()
  })
  handle(IpcChannels.windowMinimize, () => getWindow()?.minimize())
  handle(IpcChannels.windowMaximize, () => {
    const win = getWindow()
    if (!win) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })
  handle(IpcChannels.windowClose, () => getWindow()?.close())
}
