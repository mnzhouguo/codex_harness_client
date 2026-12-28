// The real profile and a disposable test profile each use their own OS encryption key.
const { app, safeStorage } = require('electron')
const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { spawnSync } = require('node:child_process')
const receiving = app.commandLine.hasSwitch('user-data-dir')
if (!receiving) app.setPath('userData', join(app.getPath('appData'), require('../../../package.json').name))

app.whenReady().then(() => {
  if (receiving) {
    const input = readFileSync(0, 'utf8')
    if (!JSON.parse(input).keys) throw Error()
    const encrypted = safeStorage.encryptString(input)
    writeFileSync(join(app.getPath('userData'), 'test-model.enc'), encrypted.toString('base64'))
  } else {
    const state = JSON.parse(readFileSync(process.argv[3], 'utf8'))
    const id = state.activeProviderId ?? state.codexModelProvider
    const key = state.encryptedKeys
      ? JSON.parse(safeStorage.decryptString(Buffer.from(state.encryptedKeys, 'base64'))).keys[id]
      : state.llmProviders.find(provider => provider.id === id)?.apiKey
    if (!key) throw Error()
    const result = spawnSync(process.execPath, [__filename, '--user-data-dir=' + join(process.argv[2], 'electron-profile')], {
      windowsHide: true, timeout: 15000, input: JSON.stringify({ keys: { [id]: key } }),
    })
    if (result.status !== 0) throw Error()
  }
  app.quit()
}).catch(() => app.exit(1))
