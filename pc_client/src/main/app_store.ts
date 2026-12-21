import { existsSync, mkdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, isAbsolute, join } from 'node:path'
import { archiveChatFiles } from '../core/chat_attachments'
import { LocalStore, clearResidualRunning } from '../core/local_store'
import { detectDefaultCodexBinaryPath, resolveDefaultCodexHomePath } from '../core/path_defaults'
import { findProvider, mergeProviders, resolveCodexProvider, syncCodexHomeConfig } from '../core/llm_providers'
import { buildAdditionalContext } from '../core/additional_context_builder'
import { FileOpenResolver } from '../core/file_citation'
import { collectDeliveredFiles } from '../core/file_delivery'
import { hasKey, supportsCodex } from '../shared/models/llm_provider'
import type { Conversation } from '../shared/models/conversation'
import type { LlmProvider } from '../shared/models/llm_provider'
import type { BrainstormSession } from '../shared/models/brainstorm_session'
import { createTimelineItem } from '../shared/models/message'
import { CodexConversation } from './codex_conversation'
import { RuntimeSupervisor } from './runtime_supervisor'
import { workList, workRequest, type WorkData } from './work_node'

function resolveProtocolPath(): string {
  const candidates = [
    join(__dirname, '../../src/assets/prompts/protocol.txt'),
    join(process.cwd(), 'src/assets/prompts/protocol.txt'),
    join(process.cwd(), 'pc_client/src/assets/prompts/protocol.txt'),
  ]
  return candidates.find((p) => existsSync(p)) ?? candidates[0]
}

export type WorkGroup = { name: string; path: string }

function pathKey(path: string): string {
  return path.replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase()
}

export type AppState = {
  conversations: Conversation[]
  activeId: string | null
  workDirectory: string
  groups: WorkGroup[]
  llmProviders: LlmProvider[]
  activeProviderId: string
  selectedModel: string
  modelCatalog: string[]
  openDocumentPath: string | null
  openDocumentText: string
  deliveryError: string | null
  knowledgeBaseLabel: string
  composerDraft: string
  turnRunning: boolean
  pendingPrompt: unknown
  deliveredFiles: unknown[]
  cloudBaseUrl: string
  cloudWorkspaceId: number
  brainstorms: BrainstormSession[]
  activeBrainstormId: string | null
  doubaoAsrApiKey: string
  work: WorkData
  codexBinaryPath: string
  codexHomePath: string
  narLibraryPath: string
  autoStartRuntime: boolean
  runtimeStatus: 'idle' | 'ready' | 'failed'
  documentWidth: number | null
  chipExpertEmployeeId: string
  deviceCliPath: string
  ohRootPath: string
}

export class AppStore {
  conversations: Conversation[] = []
  activeId: string | null = null
  workDirectory = ''
  groups: WorkGroup[] = []
  llmProviders: LlmProvider[] = mergeProviders([])
  activeProviderId = 'talkweb'
  selectedModel = 'gpt-6.3-astra'
  modelCatalog: string[] = []
  openDocumentPath: string | null = null
  openDocumentText = ''
  deliveryError: string | null = null
  knowledgeBaseLabel = ''
  composerDraft = ''
  codexBinaryPath = detectDefaultCodexBinaryPath() ?? ''
  codexHomePath = resolveDefaultCodexHomePath()
  narLibraryPath = ''
  autoStartRuntime = true
  documentWidth: number | null = null
  chipExpertEmployeeId = ''
  deviceCliPath = ''
  ohRootPath = ''
  runtimeStatus: 'idle' | 'ready' | 'failed' = 'idle'
  cloudBaseUrl = 'http://127.0.0.1:3780'
  cloudWorkspaceId = 1
  brainstorms: BrainstormSession[] = []
  activeBrainstormId: string | null = null
  doubaoAsrApiKey = ''
  work: WorkData = { me: '', projects: [], agents: [], catalog: {}, error: '连接任务平台…' }
  onChanged?: () => void

  private store: LocalStore
  private brainstormStore: LocalStore
  private conversation: CodexConversation

  constructor(opts: { storeRoot?: string; protocolPath?: string } = {}) {
    this.store = LocalStore.open('mvp_chat_state_v2.json', opts.storeRoot)
    this.brainstormStore = LocalStore.open('brainstorms.json', opts.storeRoot)
    this.conversation = new CodexConversation(
      new RuntimeSupervisor(),
      opts.protocolPath ?? resolveProtocolPath(),
    )
    this.conversation.onChanged = () => this.emit()
  }

  snapshot(): AppState {
    const active = this.active()
    return {
      conversations: this.conversations,
      activeId: this.activeId,
      workDirectory: this.workDirectory,
      groups: this.listGroups(),
      llmProviders: this.llmProviders,
      activeProviderId: this.activeProviderId,
      selectedModel: this.selectedModel,
      modelCatalog: this.modelCatalog,
      openDocumentPath: this.openDocumentPath,
      openDocumentText: this.openDocumentText,
      deliveryError: this.deliveryError,
      knowledgeBaseLabel: this.knowledgeBaseLabel,
      composerDraft: this.composerDraft,
      turnRunning: this.conversation.turnRunning,
      pendingPrompt: this.conversation.pendingPrompt,
      deliveredFiles: collectDeliveredFiles(active?.messages ?? [], this.cwdOf(active), this.openDocumentPath ?? undefined),
      cloudBaseUrl: this.cloudBaseUrl,
      cloudWorkspaceId: this.cloudWorkspaceId,
      brainstorms: this.brainstorms,
      activeBrainstormId: this.activeBrainstormId,
      doubaoAsrApiKey: this.doubaoAsrApiKey,
      work: this.work,
      codexBinaryPath: this.codexBinaryPath,
      codexHomePath: this.codexHomePath,
      narLibraryPath: this.narLibraryPath,
      autoStartRuntime: this.autoStartRuntime,
      runtimeStatus: this.conversation.isReady ? 'ready' : this.runtimeStatus,
      documentWidth: this.documentWidth,
      chipExpertEmployeeId: this.chipExpertEmployeeId,
      deviceCliPath: this.deviceCliPath,
      ohRootPath: this.ohRootPath,
    }
  }

  load(): void {
    const raw = this.store.read()
    if (!raw) {
      this.createConversation()
      this.loadBrainstorms()
      return
    }
    const data = JSON.parse(raw) as Record<string, unknown>
    this.conversations = clearResidualRunning((data.conversations as Conversation[]) ?? [])
    this.activeId = (data.activeId as string) ?? this.conversations[0]?.id ?? null
    this.workDirectory = String(data.workDirectory ?? '')
    this.groups = Array.isArray(data.groups)
      ? (data.groups as WorkGroup[]).filter((g) => g && typeof g.path === 'string' && g.path.trim() && typeof g.name === 'string')
      : []
    for (const conv of this.conversations) {
      if (!conv.cwd?.trim()) conv.cwd = this.workDirectory
    }
    this.llmProviders = mergeProviders((data.llmProviders as LlmProvider[]) ?? [])
    this.activeProviderId = String(data.activeProviderId ?? data.codexModelProvider ?? 'talkweb')
    const provider = findProvider(this.llmProviders, this.activeProviderId)
    this.selectedModel = String(data.codexModel ?? provider?.defaultModel ?? 'gpt-6.3-astra')
    this.cloudBaseUrl = String(data.cloudBaseUrl ?? this.cloudBaseUrl).trim() || this.cloudBaseUrl
    this.cloudWorkspaceId = Number(data.cloudWorkspaceId ?? 1) || 1
    this.doubaoAsrApiKey = String(data.doubaoAsrApiKey ?? '').trim() || (process.env.DOUBAO_ASR_API_KEY ?? '')
    this.codexBinaryPath = String(data.codexBinaryPath ?? this.codexBinaryPath)
    this.codexHomePath = String(data.codexHomePath ?? this.codexHomePath)
    this.narLibraryPath = String(data.narLibraryPath ?? '')
    this.autoStartRuntime = data.autoStartRuntime !== false
    this.documentWidth = typeof data.documentWidth === 'number' ? data.documentWidth : null
    this.chipExpertEmployeeId = String(data.chipExpertEmployeeId ?? '').trim()
    this.deviceCliPath = String(data.deviceCliPath ?? '').trim()
    this.ohRootPath = String(data.ohRootPath ?? '').trim()
    if (this.conversations.length === 0) this.createConversation()
    this.loadBrainstorms()
    const openPath = typeof data.openFilePath === 'string' ? data.openFilePath.trim() : ''
    if (openPath) this.openWorkspaceFile(openPath)
  }

  private loadBrainstorms(): void {
    const raw = this.brainstormStore.read()
    if (!raw) return
    const data = JSON.parse(raw) as { items?: BrainstormSession[]; activeId?: string | null }
    this.brainstorms = data.items ?? []
    this.activeBrainstormId = data.activeId ?? null
  }

  persist(): void {
    const prev = this.store.read()
    const data = prev ? (JSON.parse(prev) as Record<string, unknown>) : {}
    this.store.write(
      JSON.stringify({
        ...data,
        conversations: this.conversations,
        activeId: this.activeId,
        workDirectory: this.workDirectory,
        groups: this.groups,
        llmProviders: this.llmProviders,
        activeProviderId: this.activeProviderId,
        codexModel: this.selectedModel,
        cloudBaseUrl: this.cloudBaseUrl,
        cloudWorkspaceId: this.cloudWorkspaceId,
        doubaoAsrApiKey: this.doubaoAsrApiKey,
        codexBinaryPath: this.codexBinaryPath,
        codexHomePath: this.codexHomePath,
        narLibraryPath: this.narLibraryPath,
        autoStartRuntime: this.autoStartRuntime,
        documentWidth: this.documentWidth,
        chipExpertEmployeeId: this.chipExpertEmployeeId,
        deviceCliPath: this.deviceCliPath,
        ohRootPath: this.ohRootPath,
        openFilePath: this.openDocumentPath,
      }),
    )
  }

  createConversation(): Conversation {
    const conv: Conversation = {
      id: `c-${Date.now()}`,
      title: '新对话',
      updatedAt: new Date().toISOString(),
      messages: [],
      threadId: null,
      engine: 'codex',
      expertSkillRoots: [],
      cwd: this.workDirectory,
    }
    this.conversations.unshift(conv)
    this.activeId = conv.id
    this.persist()
    this.emit()
    return conv
  }

  selectConversation(id: string): void {
    this.activeId = id
    this.emit()
  }

  selectBrainstorm(id: string | null): void {
    this.activeBrainstormId = id
    this.emit()
  }

  selectModel(model: string): void {
    this.selectedModel = model
    const provider = findProvider(this.llmProviders, this.activeProviderId)
    if (provider) provider.defaultModel = model
    this.persist()
    this.emit()
  }

  async refreshWork(): Promise<WorkData> {
    this.work = await workList(this.cloudBaseUrl, this.cloudWorkspaceId)
    this.emit()
    return this.work
  }

  async requestWork(body: Record<string, unknown>): Promise<unknown> {
    const result = await workRequest(this.cloudBaseUrl, body, this.cloudWorkspaceId)
    await this.refreshWork()
    return result
  }

  active(): Conversation | undefined {
    return this.conversations.find((c) => c.id === this.activeId)
  }

  cwdOf(conv?: Conversation): string {
    return (conv?.cwd || this.workDirectory || '').trim()
  }

  listGroups(): WorkGroup[] {
    const groups: WorkGroup[] = []
    const add = (path: string, name?: string) => {
      const trimmed = path.trim()
      if (!trimmed || groups.some((g) => pathKey(g.path) === pathKey(trimmed))) return
      groups.push({ name: name?.trim() || basename(trimmed) || trimmed, path: trimmed })
    }
    for (const group of this.groups) add(group.path, group.name)
    for (const conv of this.conversations) if (conv.cwd) add(conv.cwd)
    add(this.workDirectory)
    return groups
  }

  private rememberGroup(path: string, name: string): void {
    if (!this.groups.some((g) => pathKey(g.path) === pathKey(path))) this.groups.push({ name, path })
  }

  private useGroupDirectory(path: string): void {
    if (!existsSync(path) || !statSync(path).isDirectory()) throw new Error('分组工作目录不存在')
    this.workDirectory = path
    const conv = this.active()
    if (conv && conv.messages.length === 0 && pathKey(conv.cwd ?? '') !== pathKey(path)) {
      conv.cwd = path
      conv.threadId = null
    }
  }

  selectGroup(path: string): void {
    const target = path.trim()
    const known = this.listGroups().find((g) => pathKey(g.path) === pathKey(target))
    this.useGroupDirectory(target)
    this.rememberGroup(target, known?.name || basename(target) || target)
  }

  addLocalFolderGroup(path: string): void {
    const target = path.trim()
    this.useGroupDirectory(target)
    this.rememberGroup(target, basename(target) || target)
  }

  createGroup(name: string, parent: string): void {
    const groupName = name.trim()
    if (!groupName) throw new Error('请输入分组名称')
    if (/[<>:"/\\|?*]/.test(groupName) || groupName === '.' || groupName === '..' || /[. ]$/.test(groupName)) {
      throw new Error('分组名称包含不能用于文件夹的字符')
    }
    const location = parent.trim()
    if (!location || !isAbsolute(location) || !existsSync(location) || !statSync(location).isDirectory()) {
      throw new Error('保存位置不存在')
    }
    const target = join(location, groupName)
    if (existsSync(target) && !statSync(target).isDirectory()) throw new Error('同名文件已存在')
    mkdirSync(target, { recursive: true })
    this.useGroupDirectory(target)
    this.rememberGroup(target, groupName)
  }

  private runtimeLaunch() {
    const cwd = this.workDirectory.trim()
    if (!cwd) throw new Error('工程工作目录未配置')
    const provider = resolveCodexProvider(this.llmProviders, this.activeProviderId)
    if (!provider || !supportsCodex(provider)) {
      throw new Error('当前提供商 wireApi 必须为 responses 方可启动 Codex')
    }
    if (!hasKey(provider)) throw new Error('未配置 API Key')
    const binary = this.codexBinaryPath.trim() || detectDefaultCodexBinaryPath()
    if (!binary) throw new Error('未找到 codex_harness 自编译产物')
    const home = this.codexHomePath.trim() || resolveDefaultCodexHomePath()
    syncCodexHomeConfig({ homePath: home, providers: this.llmProviders, codexProvider: provider })
    return { provider, binary, home, apiEnv: { [provider.envKey]: provider.apiKey, NAR_API_KEY: provider.apiKey } }
  }

  async startRuntime(): Promise<boolean> {
    try {
      const launch = this.runtimeLaunch()
      await this.conversation.dispose()
      await this.conversation.ensureRuntime({
        codexBinary: launch.binary,
        codexHome: launch.home,
        apiEnv: launch.apiEnv,
      })
      for (const conv of this.conversations) conv.threadId = null
      this.runtimeStatus = 'ready'
      this.persist()
      this.emit()
      return true
    } catch {
      this.runtimeStatus = 'failed'
      this.emit()
      return false
    }
  }

  async stopRuntime(): Promise<void> {
    await this.clearThreads()
    this.runtimeStatus = 'idle'
    this.emit()
  }

  async sendUserMessage(text: string, attachments: string[] = []): Promise<void> {
    const conv = this.active()
    if (!conv) return
    const cwd = this.cwdOf(conv)
    if (!cwd) throw new Error('请先设置工作目录')
    if (this.knowledgeBaseLabel && cwd === this.knowledgeBaseLabel) {
      throw new Error('知识库路径不得顶替 cwd')
    }
    const provider = resolveCodexProvider(this.llmProviders, this.activeProviderId)
    if (!provider || !supportsCodex(provider)) {
      throw new Error('当前提供商 wireApi 必须为 responses 方可启动 Codex')
    }
    if (!hasKey(provider)) throw new Error('未配置 API Key')
    const binary = this.codexBinaryPath.trim() || detectDefaultCodexBinaryPath()
    if (!binary) throw new Error('未找到 codex_harness 自编译产物')
    const home = this.codexHomePath.trim() || resolveDefaultCodexHomePath()
    syncCodexHomeConfig({ homePath: home, providers: this.llmProviders, codexProvider: provider })

    if (this.conversation.turnRunning) {
      if (text.trim()) {
        try {
          await this.conversation.steer(text)
          conv.messages.push(createTimelineItem({ id: `u-${Date.now()}`, kind: 'userText', text }))
        } catch {
          this.composerDraft = text
        }
      }
      this.emit()
      return
    }

    const apiEnv = { [provider.envKey]: provider.apiKey, NAR_API_KEY: provider.apiKey }
    if (!this.conversation.isReady) {
      await this.conversation.ensureRuntime({
        codexBinary: binary,
        codexHome: home,
        apiEnv,
      })
    }

    conv.threadId = await this.conversation.bindThread({
      cwd,
      threadId: conv.threadId,
      model: this.selectedModel || provider.defaultModel,
      modelProvider: provider.id,
      expertSystemPrompt: conv.expertSystemPrompt,
      expertRole: conv.expertRole,
    })

    conv.messages.push(createTimelineItem({ id: `u-${Date.now()}`, kind: 'userText', text }))
    if (conv.title === '新对话') conv.title = text.length > 18 ? `${text.slice(0, 18)}…` : text
    this.emit()

    const archived = attachments.length ? archiveChatFiles(cwd, conv.id, attachments) : []
    const additional = buildAdditionalContext({
      knowledgeBaseLabel: this.knowledgeBaseLabel || undefined,
      chatAttachments: archived.length ? archived.join('\n') : undefined,
    })
    await this.conversation.send(text, conv.messages, additional, this.selectedModel || provider.defaultModel)
    if (this.openDocumentPath) this.openWorkspaceFile(this.openDocumentPath)
    conv.updatedAt = new Date().toISOString()
    this.persist()
    this.emit()
  }

  async stopTurn(): Promise<void> {
    await this.conversation.stop()
    this.emit()
  }

  answerPrompt(result: Record<string, unknown>): void {
    this.conversation.answerPrompt(result)
  }

  async clearThreads(): Promise<void> {
    for (const conv of this.conversations) conv.threadId = null
    await this.conversation.dispose()
    this.persist()
    this.emit()
  }

  private resolveWorkspaceFile(path: string): string {
    const conv = this.active()
    const resolver = new FileOpenResolver(this.cwdOf(conv))
    const resolved = resolver.resolve(path, (p) => {
      try {
        return existsSync(p) ? realpathSync(p) : p
      } catch {
        return null
      }
    })
    if (!resolved) throw new Error('路径超出工作目录')
    if (!existsSync(resolved)) {
      throw new Error(
        `PathNotFoundException: Cannot open file, path = '${resolved}' (OS Error: 系统找不到指定的文件。, errno = 2)`,
      )
    }
    return resolved
  }

  readWorkspaceFile(path: string): string {
    return readFileSync(this.resolveWorkspaceFile(path), 'utf8')
  }

  readWorkspaceFileBase64(path: string): string {
    return readFileSync(this.resolveWorkspaceFile(path)).toString('base64')
  }

  openWorkspaceFile(path: string, line?: number): void {
    try {
      const text = this.readWorkspaceFile(path)
      this.openDocumentPath = path
      this.openDocumentText = text
      this.deliveryError = null
    } catch (error) {
      this.openDocumentPath = null
      this.openDocumentText = ''
      this.deliveryError = error instanceof Error ? error.message : String(error)
    }
    void line
    this.persist()
    this.emit()
  }

  emit(): void {
    this.onChanged?.()
  }
}
