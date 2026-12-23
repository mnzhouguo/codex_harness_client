import type { AppSnapshot } from '../shared/app_snapshot'
import { contextBridge, ipcRenderer } from 'electron'
import { createApi } from '../shared/api'
import { IpcChannels } from '../shared/ipc'

const api = createApi(
  (channel, ...args) => ipcRenderer.invoke(channel, ...args),
  (cb) => {
    const listener = (_event: unknown, state: AppSnapshot) => cb(state)
    ipcRenderer.on(IpcChannels.stateSync, listener)
    return () => ipcRenderer.removeListener(IpcChannels.stateSync, listener)
  },
)
contextBridge.exposeInMainWorld('api', api)
