import { contextBridge, ipcRenderer } from 'electron'
import { IpcChannels } from '../shared/ipc'

contextBridge.exposeInMainWorld('api', {
  getState: () => ipcRenderer.invoke(IpcChannels.stateGet),
  onState: (cb: (state: unknown) => void) => {
    const listener = (_event: unknown, state: unknown) => cb(state)
    ipcRenderer.on(IpcChannels.stateSync, listener)
    return () => ipcRenderer.removeListener(IpcChannels.stateSync, listener)
  },
  createConversation: () => ipcRenderer.invoke(IpcChannels.conversationCreate),
  selectConversation: (id: string) => ipcRenderer.invoke(IpcChannels.conversationSelect, id),
  send: (text: string, files?: string[]) => ipcRenderer.invoke(IpcChannels.conversationSend, text, files),
  stop: () => ipcRenderer.invoke(IpcChannels.conversationStop),
  answerPrompt: (result: unknown) => ipcRenderer.invoke(IpcChannels.promptAnswer, result),
  openFile: (path: string, line?: number) => ipcRenderer.invoke(IpcChannels.fileOpen, path, line),
  readFile: (path: string, encoding?: 'utf8' | 'base64') => ipcRenderer.invoke(IpcChannels.fileRead, path, encoding),
  saveFile: (path: string, contents: string) => ipcRenderer.invoke(IpcChannels.fileSave, path, contents),
  revealFile: (path: string) => ipcRenderer.invoke(IpcChannels.fileReveal, path),
  openDirectory: () => ipcRenderer.invoke(IpcChannels.dialogOpenDirectory),
  pickFile: () => ipcRenderer.invoke(IpcChannels.dialogOpenFile),
  getSettings: () => ipcRenderer.invoke(IpcChannels.settingsGet),
  saveSettings: (patch: unknown) => ipcRenderer.invoke(IpcChannels.settingsSave, patch),
  minimize: () => ipcRenderer.invoke(IpcChannels.windowMinimize),
  maximize: () => ipcRenderer.invoke(IpcChannels.windowMaximize),
  close: () => ipcRenderer.invoke(IpcChannels.windowClose),
  clipboardFiles: () => ipcRenderer.invoke(IpcChannels.clipboardFiles),
  asrStart: (apiKey: string) => ipcRenderer.invoke(IpcChannels.asrStart, apiKey),
  asrPcm: (pcm: Uint8Array) => ipcRenderer.invoke(IpcChannels.asrPcm, pcm),
  asrStop: () => ipcRenderer.invoke(IpcChannels.asrStop),
  steer: (text: string, files?: string[]) => ipcRenderer.invoke(IpcChannels.conversationSteer, text, files),
  workList: () => ipcRenderer.invoke(IpcChannels.workList),
  workRequest: (body: unknown) => ipcRenderer.invoke(IpcChannels.workRequest, body),
  brainstormSelect: (id: string | null) => ipcRenderer.invoke(IpcChannels.brainstormSelect, id),
  selectModel: (model: string) => ipcRenderer.invoke(IpcChannels.modelSelect, model),
  stopRuntime: () => ipcRenderer.invoke(IpcChannels.runtimeStop),
})
