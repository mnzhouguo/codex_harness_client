/// <reference types="electron-vite/node" />
import createAssetWorker from './project/asset_worker?nodeWorker'
import { app, BrowserWindow, safeStorage } from 'electron'
import { AppStore } from './app_store'
import { registerIpc } from './ipc/index'
import { createMainWindow } from './window'
import { IpcChannels } from '../shared/ipc'

import {serveOntologyJobs} from './conversation/ontology_jobs'
const store = new AppStore({ storeRoot: process.env.PC_CLIENT_STORE_ROOT, safeStorage, createAssetWorker })
let mainWindow: BrowserWindow | null = null

app.setAppUserModelId('com.enterprise.aispace')

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  })

  app.whenReady().then(() => {
    try {
      store.load()
    } catch (error) {
      mainWindow = createMainWindow(error instanceof Error ? error.message : String(error))
      return
    }
    app.once('before-quit',serveOntologyJobs(store))
    void store.projects.refresh()
    if (store.settings.autoStartRuntime && store.workspace.workDirectory.trim()) void store.startRuntime()
    mainWindow = createMainWindow()
    registerIpc(store, () => mainWindow)
    store.onChanged = () => {
      mainWindow?.webContents.send(IpcChannels.stateSync, store.snapshot())
    }
    mainWindow.on('closed', () => {
      mainWindow = null
    })
  })
}

app.on('window-all-closed', () => app.quit())
app.once('before-quit', (event) => {
  event.preventDefault()
  void store.dispose().finally(() => app.quit())
})
