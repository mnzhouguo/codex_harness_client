import { existsSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { resolveCodexPaths } from '../../../src/core/path_defaults'
import { config } from '../../../src/core/client_config'
import { appRootDir } from '../../../src/core/local_store'

export type LiveEnv = {
  binary: string
  stateFile: string
  state: Record<string, unknown>
}

export function loadLiveEnv(): LiveEnv {
  const { binary } = resolveCodexPaths()
  if (!binary) {
    throw new Error('缺少自编译 codex.exe，直播任务失败')
  }
  const current = join(appRootDir(), config.storage.desktop)
  const stateFile = existsSync(current) ? current : join(appRootDir(), config.storage.legacy)
  if (!existsSync(stateFile)) throw new Error('缺少本机状态文件，直播任务失败')
  const state = JSON.parse(readFileSync(stateFile, 'utf8')) as Record<string, unknown>
  const providers = Array.isArray(state.llmProviders) ? state.llmProviders : []
  const activeId = String(state.activeProviderId ?? state.codexModelProvider ?? '')
  const active =
    providers.find((p) => p && typeof p === 'object' && String((p as { id?: string }).id) === activeId) ??
    providers[0]
  const key = String((active as { apiKey?: string } | undefined)?.apiKey ?? '').trim()
  if (!key && !state.encryptedKeys) throw new Error('缺少 API Key，直播任务失败')
  return { binary, stateFile, state }
}

export function prepareStore(cwd: string, env: LiveEnv, cloudBaseUrl: string): string {
  const root = mkdtempSync(join(tmpdir(), 'pc_live_store_'))
  writeFileSync(join(root, 'client.config.json'), JSON.stringify({
    ...config, team: { ...config.team, baseUrl: cloudBaseUrl },
  }))
  const state = {
    llmProviders: (env.state.llmProviders as Record<string, unknown>[]).map(p => ({ ...p, apiKey: '' })),
    activeProviderId: env.state.activeProviderId ?? env.state.codexModelProvider,
    codexModel: env.state.codexModel,
    codexBinaryPath: env.binary,
    codexHomePath: join(root, 'test-codex-home'),
    autoStartRuntime: false,
    conversations: [],
    activeId: null,
    workDirectory: cwd,
    openDocumentPath: null,
    openDocumentText: '',
    openFilePath: null,
    deliveryError: null,
  }
  // Electron binds safeStorage to a profile. Pass only the active test key through a private pipe.
  const helper = resolve('tests/live/support/profile.cjs')
  const electron = require('electron') as string
  const target = spawnSync(electron, [helper, root, env.stateFile], { windowsHide: true, timeout: 20000 })
  if (target.status !== 0) throw Error('初始化测试模型失败')
  const path = join(root, 'electron-profile', 'test-model.enc')
  const encryptedKeys = readFileSync(path, 'utf8')
  unlinkSync(path)
  writeFileSync(join(root, config.storage.desktop), JSON.stringify({ ...state, encryptedKeys }))
  return root
}

export function tempCwd(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix))
}
