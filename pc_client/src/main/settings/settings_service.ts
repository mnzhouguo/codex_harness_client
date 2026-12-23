import { findProvider, mergeProviders } from '../../core/llm_providers'
import { resolveCodexPaths } from '../../core/path_defaults'
import type { LlmProvider } from '../../shared/models/llm_provider'

export class SettingsService {
  llmProviders: LlmProvider[] = mergeProviders([])
  activeProviderId = 'talkweb'
  selectedModel = 'gpt-6.3-astra'
  modelCatalog: string[] = []
  private readonly defaults = this.detectCodexPaths()
  codexBinaryPath = this.defaults.binary
  codexHomePath = this.defaults.home
  autoStartRuntime = true
  documentWidth: number | null = null
  cloudBaseUrl = 'http://127.0.0.1:3780'
  cloudWorkspaceId = 1
  doubaoAsrApiKey = ''

  detectCodexPaths() {
    return resolveCodexPaths({ resourcesPath: process.defaultApp ? undefined : process.resourcesPath })
  }

  load(data: Record<string, unknown>) {
    this.llmProviders = mergeProviders((data.llmProviders as LlmProvider[]) ?? [])
    this.activeProviderId = String(data.activeProviderId ?? data.codexModelProvider ?? 'talkweb')
    const provider = findProvider(this.llmProviders, this.activeProviderId)
    this.selectedModel = String(data.codexModel ?? provider?.defaultModel ?? 'gpt-6.3-astra')
    this.cloudBaseUrl = String(data.cloudBaseUrl ?? this.cloudBaseUrl).trim() || this.cloudBaseUrl
    this.cloudWorkspaceId = Number(data.cloudWorkspaceId ?? 1) || 1
    this.doubaoAsrApiKey = String(data.doubaoAsrApiKey ?? '').trim() || (process.env.DOUBAO_ASR_API_KEY ?? '')
    this.codexBinaryPath = String(data.codexBinaryPath ?? this.codexBinaryPath)
    this.codexHomePath = String(data.codexHomePath ?? this.codexHomePath)
    this.autoStartRuntime = data.autoStartRuntime !== false
    this.documentWidth = typeof data.documentWidth === 'number' ? data.documentWidth : null
  }

  update(data: Record<string, unknown>) {
    if (typeof data.codexBinaryPath === 'string') this.codexBinaryPath = data.codexBinaryPath
    if (typeof data.codexHomePath === 'string') this.codexHomePath = data.codexHomePath
    if (typeof data.doubaoAsrApiKey === 'string' && data.doubaoAsrApiKey !== '••••••••')
      this.doubaoAsrApiKey = data.doubaoAsrApiKey
    if (typeof data.autoStartRuntime === 'boolean') this.autoStartRuntime = data.autoStartRuntime
    if (typeof data.documentWidth === 'number') this.documentWidth = data.documentWidth
  }

  serialize() {
    return {
      llmProviders: this.llmProviders,
      activeProviderId: this.activeProviderId,
      codexModel: this.selectedModel,
      cloudBaseUrl: this.cloudBaseUrl,
      cloudWorkspaceId: this.cloudWorkspaceId,
      doubaoAsrApiKey: this.doubaoAsrApiKey,
      codexBinaryPath: this.codexBinaryPath === this.defaults.binary ? undefined : this.codexBinaryPath,
      codexHomePath: this.codexHomePath === this.defaults.home ? undefined : this.codexHomePath,
      autoStartRuntime: this.autoStartRuntime,
      documentWidth: this.documentWidth,
    }
  }

  runtimeSettings() {
    return {
      binary: this.codexBinaryPath.trim() || this.detectCodexPaths().binary,
      home: this.codexHomePath.trim() || this.defaults.home,
      providers: this.llmProviders,
    }
  }
}
