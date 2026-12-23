import { readMinutes } from './asset_minutes'
import { rdTool, skillText } from './rd_tools'
import { TeamClient } from './team_client'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { LocalStore, clearResidualRunning } from '../core/local_store'
import { detectDefaultCodexBinaryPath, resolveDefaultCodexHomePath } from '../core/path_defaults'
import { findProvider, mergeProviders } from '../core/llm_providers'
import { FileOpenResolver } from '../core/file_citation'
import { collectDeliveredFiles } from '../core/file_delivery'
import { resolveProject, restoreConversation } from './conversation_environment'
import { RuntimeManager } from './runtime_manager'
import { isBinaryPreview, previewKind } from '../shared/filePreviewKind'
import type { Conversation, ConversationEnvironment, RunTarget } from '../shared/models/conversation'
import type { LlmProvider } from '../shared/models/llm_provider'
import type { BrainstormSession } from '../shared/models/brainstorm_session'
import { createTimelineItem } from '../shared/models/message'
import { workMemberId, workList, workRequest, type WorkData } from './work_node'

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
  runTarget: RunTarget | null
  runningId: string | null
  runStates: Record<string, string>
  pendingPrompt: ReturnType<RuntimeManager['prompt']>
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
  private drafts = new Map<string, string>()
  codexBinaryPath = detectDefaultCodexBinaryPath() ?? ''
  codexHomePath = resolveDefaultCodexHomePath()
  narLibraryPath = ''
  autoStartRuntime = true
  documentWidth: number | null = null
  chipExpertEmployeeId = ''
  deviceCliPath = ''
  ohRootPath = ''
  cloudBaseUrl = 'http://127.0.0.1:3780'
  cloudWorkspaceId = 1
  brainstorms: BrainstormSession[] = []
  activeBrainstormId: string | null = null
  doubaoAsrApiKey = ''
  work: WorkData = { me: '', projects: [], agents: [], catalog: {}, error: '连接任务平台…' }
  onChanged?: () => void

  private store: LocalStore
  private brainstormStore: LocalStore
  readonly runtime: RuntimeManager
  private ownerId = ''
  private team?: TeamClient
  private workRevision = 0
  private rdRoot = join(dirname(resolveProtocolPath()), '../rd').replace('app.asar', 'app.asar.unpacked')
  private bindings = new Map<string, string>()
  private jobs = new Set<string>()
  private polling?: ReturnType<typeof setInterval>

  constructor(opts: { storeRoot?: string; protocolPath?: string } = {}) {
    this.store = LocalStore.open('mvp_chat_state_v2.json', opts.storeRoot)
    this.brainstormStore = LocalStore.open('brainstorms.json', opts.storeRoot)
    this.runtime = new RuntimeManager(opts.protocolPath ?? resolveProtocolPath(), () => this.emit())
  }

  snapshot(): AppState {
    const active = this.active()
    const target = this.runtime.targetFor(active?.id)
    return {
      conversations: this.conversations.filter((c) => this.owns(c)),
      activeId: this.activeId,
      workDirectory: this.workDirectory,
      groups: this.listGroups(),
      llmProviders: this.llmProviders.map((p) => ({ ...p, apiKey: p.apiKey ? '••••••••' : '' })),
      activeProviderId: active?.environment.providerId ?? this.activeProviderId,
      selectedModel: active?.environment.model ?? this.selectedModel,
      modelCatalog: this.modelCatalog,
      openDocumentPath: this.openDocumentPath,
      openDocumentText: this.openDocumentText,
      deliveryError: this.deliveryError,
      knowledgeBaseLabel: active?.environment.knowledgeBaseLabel ?? this.knowledgeBaseLabel,
      composerDraft: this.drafts.get(active?.id ?? '') ?? '',
      turnRunning: !!target,
      runTarget: target,
      runningId: this.runtime.runningId,
      runStates: this.runtime.states(),
      pendingPrompt: target ? this.runtime.prompt(target.conversationId) : null,
      deliveredFiles: collectDeliveredFiles(
        active?.messages ?? [],
        this.cwdOf(active),
        this.openDocumentPath ?? undefined,
      ),
      cloudBaseUrl: this.cloudBaseUrl,
      cloudWorkspaceId: this.cloudWorkspaceId,
      brainstorms: this.brainstorms,
      activeBrainstormId: this.activeBrainstormId,
      doubaoAsrApiKey: this.doubaoAsrApiKey ? '••••••••' : '',
      work: this.work,
      codexBinaryPath: this.codexBinaryPath,
      codexHomePath: this.codexHomePath,
      narLibraryPath: this.narLibraryPath,
      autoStartRuntime: this.autoStartRuntime,
      runtimeStatus: this.runtime.status,
      documentWidth: this.documentWidth,
      chipExpertEmployeeId: this.chipExpertEmployeeId,
      deviceCliPath: this.deviceCliPath,
      ohRootPath: this.ohRootPath,
    }
  }

  load(): void {
    const raw = this.store.read()
    const data: Record<string, unknown> = raw ? JSON.parse(raw) : {}
    this.workDirectory = String(data.workDirectory ?? '')
    this.groups = Array.isArray(data.groups)
      ? (data.groups as WorkGroup[]).filter(
          (g) => g && typeof g.path === 'string' && g.path.trim() && typeof g.name === 'string',
        )
      : []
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
    this.ownerId = workMemberId(this.cloudBaseUrl, this.cloudWorkspaceId)
    const saved = (data.conversations ?? []) as Parameters<typeof restoreConversation>[0][]
    this.conversations = clearResidualRunning(
      saved.map((chat) =>
        restoreConversation(
          chat,
          this.defaultEnvironment(),
          this.ownerId,
          this.cloudWorkspaceId,
          this.cloudBaseUrl,
        ),
      ),
    )
    this.activeId =
      this.conversations.find((c) => c.id === data.activeId && this.owns(c))?.id ??
      this.conversations.find((c) => this.owns(c))?.id ??
      null
    if (!this.active()) this.createConversation()
    this.loadBrainstorms()
    const openPath = typeof data.openFilePath === 'string' ? data.openFilePath.trim() : ''
    const active = this.active()
    if (active && (active.id === data.activeId || !saved.length) && openPath) active.openFilePath ??= openPath
    if (active?.openFilePath) this.loadDocument(active.openFilePath)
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
      }),
    )
  }

  private owns(chat: Conversation) {
    return (
      chat.ownerId === this.ownerId &&
      chat.workspaceId === this.cloudWorkspaceId &&
      chat.origin === this.cloudBaseUrl
    )
  }

  private defaultEnvironment(): ConversationEnvironment {
    return {
      cwd: this.workDirectory,
      providerId: this.activeProviderId,
      model: this.selectedModel,
      knowledgeBaseLabel: this.knowledgeBaseLabel,
      expertSkillRoots: [],
    }
  }

  createConversation(projectId?: string, taskId?: string): Conversation {
    const project = projectId ? resolveProject(this.work, this.ownerId, projectId, taskId).context : undefined
    const environment = this.defaultEnvironment()
    if (project) {
      environment.project = project
      environment.expertPackageVersion = project.capabilityVersion
      if (this.team)
        environment.expertSkillRoots = project.skillIds
          .filter((s) => ['arkui-adapt', 'device-review'].includes(s))
          .map((s) => join(this.rdRoot, 'skills', s))
      environment.knowledgeBaseLabel = ''
      environment.cwd =
        this.conversations.find(
          (chat) =>
            this.owns(chat) && chat.environment.project?.projectId === projectId && chat.environment.cwd,
        )?.environment.cwd ?? ''
    }
    const conv: Conversation = {
      id: randomUUID(),
      ownerId: this.ownerId,
      origin: this.cloudBaseUrl,
      workspaceId: this.cloudWorkspaceId,
      environment,
      title: project?.taskTitle || project?.projectTitle || '新对话',
      updatedAt: new Date().toISOString(),
      messages: [],
      threadId: null,
      engine: 'codex',
    }
    this.conversations.unshift(conv)
    this.activate(conv)
    this.persist()
    this.emit()
    return conv
  }

  selectConversation(id: string): void {
    const chat = this.conversations.find((c) => c.id === id && this.owns(c))
    if (!chat) throw new Error('对话不可用')
    this.activate(chat)
    this.emit()
  }

  private activate(chat: Conversation) {
    this.activeId = chat.id
    this.openDocumentPath = null
    this.openDocumentText = ''
    this.deliveryError = null
    if (chat.openFilePath) this.loadDocument(chat.openFilePath)
  }

  requireActive(id: unknown): Conversation {
    const chat = this.active()
    if (!chat || chat.id !== id) throw new Error('已切换对话，请重试')
    return chat
  }

  consumeDraft(id: string) {
    this.drafts.delete(id)
    this.emit()
  }

  selectBrainstorm(id: string | null): void {
    this.activeBrainstormId = id
    this.emit()
  }

  selectModel(model: string): void {
    const chat = this.active()
    if (!chat || this.runtime.targetFor(chat.id) || chat.environment.model === model) return
    chat.environment = { ...chat.environment, model }
    this.persist()
    this.emit()
  }

  async refreshWork(): Promise<WorkData> {
    const rev = ++this.workRevision
    const work = this.team
      ? await this.team
          .request({ op: 'list' })
          .catch((e) => ({
            account: this.work.account ?? { name: '登录已失效' },
            error: String(e),
            projects: [],
          }))
      : await workList(this.cloudBaseUrl, this.cloudWorkspaceId)
    if (rev !== this.workRevision) return this.work
    this.work = work
    if (this.team && this.bindings.size) {
      for (const p of (this.work.projects ?? []) as WorkData[]) {
        const path = this.bindings.get(String(p.id))
        if (path && p.phase === 'ready' && p.approved && !this.jobs.has(String(p.id))) {
          void this.startJob(p, path).catch((error) => {
            this.bindings.delete(String(p.id))
            this.work.error = String(error)
            this.emit()
          })
        }
      }
    }
    this.emit()
    return this.work
  }

  private async startJob(project: WorkData, path: string) {
    const client = this.team
    const id = String(project.id)
    if (!client || project.developer !== this.ownerId || project.phase !== 'ready' || this.jobs.has(id))
      throw Error('当前无法启动')
    const cwd = realpathSync(path)
    this.jobs.add(id)
    try {
      const info = await rdTool(this.rdRoot, cwd, 'project_query')
      if (!info.entry || !info.build) throw Error('请选择包含 entry 页面和 build-profile.json5 的样例根目录')
      if (!info.toolchain) throw Error('尚未配置 WORK_HVIGOR_JS，已保留待执行状态')
      const env = this.defaultEnvironment()
      env.cwd = cwd
      env.project = resolveProject(this.work, this.ownerId, id, id + '-0').context
      env.expertPackageVersion = env.project.capabilityVersion
      env.expertRole = (this.work.agents as { id: string; role: string }[]).find(
        (a) => a.id === project.agent,
      )?.role
      env.expertEmployeeId = String(project.agent)
      env.expertSkillRoots = [join(this.rdRoot, 'skills', 'arkui-adapt')]
      env.expertSystemPrompt = this.projectExpert()
      const chat: Conversation = {
        id: randomUUID(),
        environment: env,
        ownerId: this.ownerId,
        workspaceId: this.cloudWorkspaceId,
        origin: this.cloudBaseUrl,
        title: '自动适配 · ' + project.title,
        engine: 'codex',
        messages: [],
        threadId: null,
        updatedAt: new Date().toISOString(),
      }
      const claim = await client.request({ op: 'claim', project: id, rev: project.rev })
      const lease = { project: id, rev: claim.rev, run: claim.run }
      this.bindings.set(id, cwd)
      if (!this.polling)
        this.polling = setInterval(() => {
          void this.refreshWork()
        }, 20000)
      this.conversations.unshift(chat)
      void this.refreshWork()
      let valid = true
      const timer = setInterval(() => {
        void client.request({ ...lease, op: 'renew' }).catch(() => {
          valid = false
          const target = this.runtime.targetFor(chat.id)
          if (target) void this.runtime.stop(target).catch(() => {})
        })
      }, 25000)
      let digest: string | undefined
      try {
        const reason = (project.events as { detail: { reason?: string; report?: string } }[]).find(
          (e) => e.detail.reason || e.detail.report,
        )?.detail
        const task =
          skillText(this.rdRoot, 'arkui-adapt') +
          '\n仅修改 entry/src/main/ets/pages/Index.ets，完成后由系统构建。'
        await this.runtime.execute(
          chat,
          this.runtimeSettings(),
          task,
          [],
          async () => {
            if (!valid) throw Error('授权已失效')
            return JSON.stringify({ context: await this.projectContext(chat), reason })
          },
          () => {},
          async () => {
            if (!valid) throw Error('授权已失效')
            await client.request({ ...lease, op: 'renew' })
            const result = await rdTool(this.rdRoot, cwd, 'build_hap')
            const verified = await rdTool(this.rdRoot, cwd, 'verify_hap')
            if (typeof result.digest !== 'string' || result.digest !== verified.digest)
              throw Error('生成文件发生变化')
            chat.messages.push(
              createTimelineItem({
                id: randomUUID(),
                kind: 'status',
                text: '已构建 ' + result.name + ' · ' + result.digest,
              }),
            )
            digest = result.digest
          },
        )
      } catch (error) {
        chat.messages.push(createTimelineItem({ id: randomUUID(), kind: 'status', text: String(error) }))
      } finally {
        clearInterval(timer)
        this.persist()
        await this.runtime.releaseChat(chat.id)
        if (valid) await client.request({ ...lease, op: 'finish', success: !!digest, digest })
        await this.refreshWork()
      }
    } finally {
      this.jobs.delete(id)
    }
  }

  async requestWork(body: Record<string, unknown>): Promise<unknown> {
    if (body.op === 'execute') {
      const project = (this.work.projects as WorkData[]).find(
        (p) => p.id === body.project && p.rev === body.rev,
      )
      if (!project || typeof body.path !== 'string') throw Error('项目已变化，请刷新')
      return this.startJob(project, body.path).then(() => ({ ok: true }))
    }
    if (body.op === 'login' || body.op === 'logout') {
      if (this.runtime.runningId) throw new Error('请先停止进行中的对话')
      if (this.jobs.size) throw Error('请等待执行完成')
      clearInterval(this.polling)
      this.polling = undefined
      this.bindings.clear()
      if (body.op === 'login' && this.team) throw new Error('请先退出当前账号')
      const next = body.op === 'login' ? new TeamClient(this.cloudBaseUrl, this.cloudWorkspaceId) : undefined
      const login = next ? await next.request(body) : undefined
      if (!next && this.team) await this.team.request({ op: 'logout' }).catch(() => {})
      await this.runtime.dispose()
      this.team = next
      this.ownerId = login ? String(login.me) : workMemberId(this.cloudBaseUrl, this.cloudWorkspaceId)
      this.work = { projects: [] }
      this.activeId = null
      const chat = this.conversations.find((c) => this.owns(c))
      if (chat) this.activate(chat)
      else this.createConversation()
      return this.refreshWork()
    }
    if (this.team && body.op === 'inspect' && body.kind === 'build') {
      const p = (this.work.projects as WorkData[]).find((p) => p.id === body.project && p.rev === body.rev)
      if (!p || p.phase !== 'share' || p.developer !== this.ownerId) throw Error('当前不可分享安装包')
      const finish = (p.events as { op: string; detail: { digest?: string } }[]).find(
        (e) => e.op === 'finish',
      )
      return this.team.request({ ...body, expected: finish?.detail.digest })
    }
    if (this.team && body.op === 'upload') {
      const fresh = await this.team.request({ op: 'list' })
      const p = (fresh.projects as WorkData[]).find((p) => p.id === body.project && p.rev === body.rev)
      if (
        !p ||
        (body.kind === 'build'
          ? p.developer !== this.ownerId || p.phase !== 'share'
          : p.tester !== this.ownerId || p.phase !== 'test')
      )
        throw Error('共享范围或版本已变更，请重新选择')
    }
    if (this.team && ['discard', 'inspect', 'download', 'renew'].includes(String(body.op)))
      return this.team.request(body)
    const result = this.team
      ? await this.team.request(body)
      : await workRequest(this.cloudBaseUrl, body, this.cloudWorkspaceId)
    if (body.op === 'asset_read') {
      if (result.version === 0 && !this.team) {
        const p = (this.work.projects as WorkData[]).find(p => p.id === body.project)
        if (!p) throw Error('项目已变化，请刷新')
        const text = await readMinutes(this.cloudBaseUrl, this.cloudWorkspaceId, p, body.id, this.brainstorms)
        return { version: 0, data: Buffer.from(text).toString('base64') }
      }
      return result
    }
    await this.refreshWork()
    return result
  }

  active(): Conversation | undefined {
    return this.conversations.find((c) => c.id === this.activeId && this.owns(c))
  }

  cwdOf(conv?: Conversation): string {
    return (conv?.environment.cwd ?? this.workDirectory).trim()
  }

  listGroups(): WorkGroup[] {
    const groups: WorkGroup[] = []
    const add = (path: string, name?: string) => {
      const trimmed = path.trim()
      if (!trimmed || groups.some((g) => pathKey(g.path) === pathKey(trimmed))) return
      groups.push({ name: name?.trim() || basename(trimmed) || trimmed, path: trimmed })
    }
    for (const group of this.groups) add(group.path, group.name)
    for (const conv of this.conversations) if (this.owns(conv)) add(conv.environment.cwd)
    add(this.workDirectory)
    return groups
  }

  private rememberGroup(path: string, name: string): void {
    if (!this.groups.some((g) => pathKey(g.path) === pathKey(path))) this.groups.push({ name, path })
  }

  private useGroupDirectory(path: string): void {
    if (!existsSync(path) || !statSync(path).isDirectory()) throw new Error('分组工作目录不存在')
    this.setWorkDirectory(path, true)
  }

  setWorkDirectory(path: string, fromGroup = false) {
    const conv = this.active()
    if (!conv?.environment.project || !fromGroup) this.workDirectory = path
    if (conv?.environment.project && !fromGroup) return
    if (
      conv &&
      conv.messages.length === 0 &&
      !this.runtime.targetFor(conv.id) &&
      pathKey(conv.environment.cwd) !== pathKey(path)
    ) {
      conv.environment = { ...conv.environment, cwd: path }
      delete conv.openFilePath
      this.activate(conv)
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
    if (
      /[<>:"/\\|?*]/.test(groupName) ||
      groupName === '.' ||
      groupName === '..' ||
      /[. ]$/.test(groupName)
    ) {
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

  private runtimeSettings() {
    return {
      binary: this.codexBinaryPath.trim() || detectDefaultCodexBinaryPath() || '',
      home: this.codexHomePath.trim() || resolveDefaultCodexHomePath(),
      providers: this.llmProviders,
    }
  }

  async startRuntime(): Promise<boolean> {
    const chat = this.active()
    if (!chat) return false
    try {
      await this.runtime.warmup(chat, this.runtimeSettings())
      return true
    } catch (error) {
      console.error('运行时初始化失败', error)
      return false
    }
  }

  projectExpert() {
    return this.team
      ? (JSON.parse(readFileSync(join(this.rdRoot, 'experts.json'), 'utf8')).adapt as string)
      : undefined
  }

  private async projectContext(chat: Conversation) {
    const project = chat.environment.project
    if (!project) return
    const work = this.team ? await this.team.request({ op: 'list' }) : await this.refreshWork()
    const current = resolveProject(work, chat.ownerId, project.projectId, project.taskId)
    if (JSON.stringify(current.context) !== JSON.stringify(project)) {
      throw new Error('项目配置已变更，请从项目中重新发起对话')
    }
    if (project.capabilityVersion) {
      const info = project.connectorIds.includes('project-query')
        ? await rdTool(this.rdRoot, chat.environment.cwd, 'project_query')
        : undefined
      return JSON.stringify({
        project: JSON.parse(current.description),
        info,
        knowledge: readFileSync(join(this.rdRoot, 'knowledge.md'), 'utf8'),
      })
    }
    return current.description
  }

  async sendUserMessage(text: string, attachments: string[] = []): Promise<void> {
    const chat = this.active()
    if (!chat) throw new Error('未选择对话')
    if (this.runtime.targetFor(chat.id)) throw new Error('请等待当前对话执行结束')
    const before = chat.messages.length
    try {
      await this.runtime.execute(
        chat,
        this.runtimeSettings(),
        text,
        attachments,
        () => this.projectContext(chat),
        (draft) => this.drafts.set(chat.id, draft),
      )
    } catch (error) {
      if (chat.messages.length === before) throw error
      chat.messages.push(
        createTimelineItem({
          id: randomUUID(),
          kind: 'status',
          text: error instanceof Error ? error.message : '执行失败',
        }),
      )
    } finally {
      if (chat.messages.length !== before) {
        if (this.activeId === chat.id && this.openDocumentPath) this.loadDocument(this.openDocumentPath)
        chat.updatedAt = new Date().toISOString()
        this.persist()
      }
      this.emit()
    }
  }

  async stopRuntime(): Promise<void> {
    clearInterval(this.polling)
    this.polling = undefined
    this.bindings.clear()
    await this.runtime.dispose()
    this.persist()
  }

  listFiles(path: string) {
    const chat = this.active()
    if (!chat?.environment.cwd) throw Error('请先选择工作目录')
    const dir = path ? this.resolveWorkspaceFile(path) : chat.environment.cwd
    return readdirSync(dir, { withFileTypes: true })
      .filter((file) => !file.isSymbolicLink() && !file.name.startsWith('.') && file.name !== 'node_modules')
      .map((file) => ({ name: file.name, directory: file.isDirectory() }))
      .sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name))
  }

  resolveWorkspaceFile(path: string): string {
    const conv = this.active()
    if (!conv || !this.cwdOf(conv)) throw new Error('请先设置工作目录')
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

  private loadDocument(path: string): void {
    try {
      const resolved = this.resolveWorkspaceFile(path)
      const kind = previewKind(path)
      // 二进制预览按需读取，避免把整个文件当文本放进每次状态同步。
      this.openDocumentText =
        isBinaryPreview(kind) || kind === 'archive' ? '' : readFileSync(resolved, 'utf8')
      this.openDocumentPath = path
      this.deliveryError = null
    } catch (error) {
      this.openDocumentPath = null
      this.openDocumentText = ''
      this.deliveryError = error instanceof Error ? error.message : String(error)
    }
  }

  openWorkspaceFile(path: string, _line?: number): void {
    this.loadDocument(path)
    const chat = this.active()
    if (chat) chat.openFilePath = this.openDocumentPath ?? undefined
    this.persist()
    this.emit()
  }

  emit(): void {
    this.onChanged?.()
  }
}
