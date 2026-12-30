import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { config, serviceUrl } from '../../core/client_config'
import { findProvider } from '../../core/llm_providers'
import { resolveCodexPaths } from '../../core/path_defaults'
import type { CodexKernel } from '../../shared/models/conversation'
import type { LlmProvider } from '../../shared/models/llm_provider'
import type { SessionStorage } from '../account/session_service'

const mask = '••••••••'
const expandHome = (value: string) => value.startsWith('~/') ? join(homedir(), value.slice(2)) : value

export class SettingsService {
  llmProviders: LlmProvider[] = []
  activeProviderId = ''
  selectedModel = ''
  private readonly defaults = this.detectCodexPaths()
  codexKernel: CodexKernel = 'custom'
  codexBinaryPath = this.defaults.binary
  codexHomePath = this.defaults.home
  autoStartRuntime = false
  queueFollowUps = false
  documentWidth: number | null = null
  readonly cloudBaseUrl = config.team.baseUrl
  cloudWorkspaceId = 0
  doubaoAsrApiKey = ''
  private searchPreference = false
  get webSearch() { return config.policy.allowWebSearch && this.searchPreference }
  bridgeUrl = ''
  keyFile = ''
  jobs = false

  constructor(private storage?: SessionStorage) {}

  detectCodexPaths() {
    return resolveCodexPaths({ resourcesPath: process.defaultApp ? undefined : process.resourcesPath })
  }

  load(data: Record<string, unknown>) {
    const secrets: { keys?: Record<string, string>; voice?: string } = data.encryptedKeys && this.storage
      ? JSON.parse(this.storage.decryptString(Buffer.from(String(data.encryptedKeys), 'base64'))) : {}
    // The user's saved list is authoritative, including an empty list.
    const saved: LlmProvider[] = Array.isArray(data.llmProviders) ? data.llmProviders : []
    this.llmProviders = saved.map(p => {
      if (!p.id || !/^[\w-]+$/.test(p.id)) throw Error('本机模型提供商标识无效')
      const envKey = p.envKey && /^[A-Za-z_][A-Za-z0-9_]*$/.test(p.envKey)
        ? p.envKey : 'MODEL_' + p.id.replaceAll('-', '_').toUpperCase() + '_API_KEY'
      return { id: p.id, name: p.name, baseUrl: p.baseUrl, defaultModel: p.defaultModel,
        envKey, wireApi: p.wireApi, models: p.models, catalogPath: p.catalogPath,
        apiKey: secrets.keys?.[p.id] ?? p.apiKey ?? '' }
    })
    const provider = findProvider(this.llmProviders, String(data.activeProviderId ?? data.codexModelProvider ?? ''))
    this.activeProviderId = provider?.id ?? ''
    this.selectedModel = provider ? String(data.codexModel || provider.defaultModel) : ''
    this.cloudWorkspaceId = Number(data.cloudWorkspaceId) || 0
    this.doubaoAsrApiKey = secrets.voice ?? String(data.doubaoAsrApiKey ?? '').trim()
    this.codexKernel = data.codexKernel === 'installed' ? 'installed' : 'custom'
    this.codexBinaryPath = String(data.codexBinaryPath ?? this.codexBinaryPath)
    this.codexHomePath = String(data.codexHomePath ?? this.codexHomePath)
    this.autoStartRuntime = data.autoStartRuntime === true
    this.queueFollowUps = data.queueFollowUps === true
    this.documentWidth = typeof data.documentWidth === 'number' ? data.documentWidth : null
    this.searchPreference = data.webSearch === true
    this.setOntology(data.ontology ?? {}, true)
  }

  get ontology() {
    return { bridgeUrl: this.bridgeUrl, keyFile: this.keyFile, jobs: this.jobs }
  }

  private setOntology(input: unknown, restoring = false) {
    const { bridgeUrl = '', keyFile = '', jobs } = input as typeof this.ontology
    const url = bridgeUrl.trim() ? serviceUrl(bridgeUrl) : ''
    const key = expandHome(keyFile.trim())
    if (!!url !== !!key || (jobs && !url)) throw Error('请同时填写本体服务地址和凭证文件')
    if (key && !isAbsolute(key)) throw Error('请选择本机的本体凭证文件')
    if (!restoring && url && url !== this.bridgeUrl && key === this.keyFile) throw Error('更换本体地址时请同时指定新服务的凭证文件')
    this.bridgeUrl = url
    this.keyFile = key
    this.jobs = jobs === true
  }

  // Resolve a masked key only for its saved endpoint. Never forward it to an edited URL.
  private providerDraft(value: unknown, probe = false): LlmProvider {
    const input = value as LlmProvider
    const old = findProvider(this.llmProviders, input.id)
    if (input.id && !old) throw Error('提供商已变更，请重新打开设置')
    const baseUrl = serviceUrl(input.baseUrl)
    const name = input.name.trim()
    const defaultModel = input.defaultModel.trim()
    if (!name || (!probe && !defaultModel)) throw Error('请填写提供商名称和默认模型')
    if (old?.apiKey && (input.apiKey === mask || !input.apiKey.trim()) && serviceUrl(old.baseUrl) !== baseUrl)
      throw Error('服务地址已更改，请为新地址重新填写 API Key')
    const apiKey = input.apiKey === mask ? old?.apiKey ?? '' : input.apiKey.trim()
    const id = old?.id || 'custom_' + randomUUID().replaceAll('-', '')
    const catalogPath = input.catalogPath?.trim().replace(/^\/+/, '') || undefined
    if (catalogPath && !/^[\w-]+(?:\/[\w-]+)*$/.test(catalogPath))
      throw Error('模型列表路径仅支持相对路径，例如 v1/models')
    const same = old && serviceUrl(old.baseUrl) === baseUrl
    const models = Array.isArray(input.models) ? input.models.filter(m => typeof m === 'string' && m.trim()) : undefined
    return { id, name, baseUrl, apiKey, defaultModel, models: models ?? (same ? old.models : []),
      catalogPath, wireApi: 'responses', envKey: old?.envKey || id.toUpperCase() + '_API_KEY' }
  }

  async probe(value: unknown) {
    const p = this.providerDraft(value, true)
    if (!p.apiKey) throw Error('请填写 API Key')
    const path = p.catalogPath || 'models'
    const res = await fetch(p.baseUrl + '/' + path, {
      redirect: 'error', signal: AbortSignal.timeout(config.transport.discoveryTimeoutMs),
      headers: { authorization: 'Bearer ' + p.apiKey },
    })
    if (!res.ok) throw Error('模型服务返回 ' + res.status + '，请检查服务地址和密钥')
    const result = await res.json()
    const list: unknown[] = Array.isArray(result) ? result : (result as { data: unknown[] }).data
    const models = Array.isArray(list) ? [...new Set(list.map(m => typeof m === 'string' ? m : (m as { id?: string })?.id)
      .filter((id): id is string => typeof id === 'string' && !!id.trim()))] : []
    if (!models.length) throw Error('未发现模型，可手动填写模型 ID')
    return models
  }

  update(data: Record<string, unknown>) {
    if ('codexKernel' in data) {
      if (data.codexKernel !== 'custom' && data.codexKernel !== 'installed') throw Error('无效的 Codex 内核')
      this.codexKernel = data.codexKernel
    }
    if (data.provider) {
      const p = this.providerDraft(data.provider)
      const activate = data.activate === true || !this.activeProviderId
      if (activate && !p.apiKey) throw Error('请先填写 API Key')
      const index = this.llmProviders.findIndex(item => item.id === p.id)
      if (index < 0) this.llmProviders.push(p)
      else this.llmProviders[index] = p
      if (activate) this.activeProviderId = p.id
      if (p.id === this.activeProviderId) this.selectedModel = p.defaultModel
    }
    if (data.ontology) this.setOntology(data.ontology)
    if (config.policy.allowWebSearch && typeof data.webSearch === 'boolean') this.searchPreference = data.webSearch
    if (typeof data.codexBinaryPath === 'string') this.codexBinaryPath = data.codexBinaryPath
    if (typeof data.codexHomePath === 'string') this.codexHomePath = data.codexHomePath
    if (typeof data.doubaoAsrApiKey === 'string' && data.doubaoAsrApiKey !== mask)
      this.doubaoAsrApiKey = data.doubaoAsrApiKey.trim()
    if (typeof data.autoStartRuntime === 'boolean') this.autoStartRuntime = data.autoStartRuntime
    if (typeof data.queueFollowUps === 'boolean') this.queueFollowUps = data.queueFollowUps
    if (typeof data.documentWidth === 'number') this.documentWidth = data.documentWidth
  }

  serialize() {
    const keys = Object.fromEntries(this.llmProviders.filter(p => p.apiKey).map(p => [p.id, p.apiKey]))
    const voice = this.doubaoAsrApiKey
    const encryptedKeys = this.storage && (voice || Object.keys(keys).length)
      ? this.storage.encryptString(JSON.stringify({ keys, voice })).toString('base64') : undefined
    return {
      llmProviders: this.llmProviders.map(p => ({ ...p, apiKey: '' })),
      encryptedKeys, webSearch: this.searchPreference, ontology: this.ontology,
      activeProviderId: this.activeProviderId,
      codexModel: this.selectedModel,
      codexKernel: this.codexKernel,
      cloudWorkspaceId: this.cloudWorkspaceId,
      codexBinaryPath: this.codexBinaryPath === this.defaults.binary ? undefined : this.codexBinaryPath,
      codexHomePath: this.codexHomePath === this.defaults.home ? undefined : this.codexHomePath,
      autoStartRuntime: this.autoStartRuntime,
      queueFollowUps: this.queueFollowUps,
      documentWidth: this.documentWidth,
    }
  }

  // 对话显式传入绑定的内核，会议纪要和后台本体任务沿用原配置。
  runtimeSettings(kernel: CodexKernel = 'custom') {
    if (kernel === 'installed') return { kernel, webSearch: this.webSearch } as const
    return {
      kernel,
      binary: this.codexBinaryPath.trim() || this.detectCodexPaths().binary,
      home: this.codexHomePath.trim() || this.defaults.home,
      providers: this.llmProviders,
      webSearch: this.webSearch,
    }
  }
}
