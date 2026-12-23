import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { detectDefaultCodexBinaryPath, resolveDefaultCodexHomePath } from '../../../src/core/path_defaults'
import { appRootDir } from '../../../src/core/local_store'

export type LiveEnv = {
  binary: string
  home: string
  state: Record<string, unknown>
}

export function loadLiveEnv(): LiveEnv {
  const binary = detectDefaultCodexBinaryPath()
  if (!binary || !existsSync(binary)) {
    throw new Error('缺少自编译 codex.exe，直播任务失败')
  }
  const home = resolveDefaultCodexHomePath()
  if (!home || !existsSync(home)) {
    throw new Error('缺少本仓 CODEX_HOME，直播任务失败')
  }
  const stateFile = join(appRootDir(), 'mvp_chat_state_v2.json')
  if (!existsSync(stateFile)) throw new Error('缺少本机状态文件，直播任务失败')
  const state = JSON.parse(readFileSync(stateFile, 'utf8')) as Record<string, unknown>
  const providers = Array.isArray(state.llmProviders) ? state.llmProviders : []
  const activeId = String(state.activeProviderId ?? state.codexModelProvider ?? '')
  const active =
    providers.find((p) => p && typeof p === 'object' && String((p as { id?: string }).id) === activeId) ??
    providers[0]
  const key = String((active as { apiKey?: string } | undefined)?.apiKey ?? state.narApiKey ?? '').trim()
  if (!key) throw new Error('缺少 API Key，直播任务失败')
  return { binary, home, state }
}

export function prepareStore(cwd: string, env: LiveEnv, cloudBaseUrl: string): string {
  const root = mkdtempSync(join(tmpdir(), 'pc_live_store_'))
  const state = {
    llmProviders: env.state.llmProviders,
    activeProviderId: env.state.activeProviderId ?? env.state.codexModelProvider,
    codexModel: env.state.codexModel,
    codexBinaryPath: env.binary,
    codexHomePath: env.home,
    autoStartRuntime: false,
    cloudBaseUrl,
    conversations: [],
    activeId: null,
    workDirectory: cwd,
    openDocumentPath: null,
    openDocumentText: '',
    openFilePath: null,
    deliveryError: null,
  }
  writeFileSync(join(root, 'mvp_chat_state_v2.json'), JSON.stringify(state), 'utf8')
  return root
}

export function tempCwd(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix))
}
