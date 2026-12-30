import { randomUUID } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { isAbsolute, relative, sep } from 'node:path'
import { buildAdditionalContext } from '../../core/additional_context_builder'
import { archiveChatFiles } from '../../core/chat_attachments'
import { config } from '../../core/client_config'
import { resolveCodexProvider, syncCodexHomeConfig } from '../../core/llm_providers'
import type { CodexKernel, Conversation, RunTarget } from '../../shared/models/conversation'
import { hasKey } from '../../shared/models/llm_provider'
import { createTimelineItem, type QueuedMessage, type QueueChange } from '../../shared/models/message'
import { AppServerSession } from './app_server_session'
import type { SettingsService } from '../settings/settings_service'
import { installedCodex } from './installed_codex'
import { RuntimeSupervisor } from './runtime_supervisor'

type RuntimeSettings = ReturnType<SettingsService['runtimeSettings']> & { meeting?: boolean; writableRoots?: string[] }
type Run = RunTarget & { stopping: boolean; queued: QueuedMessage[] }

let initializing = Promise.resolve()

function contains(root: string, path: string) {
  const part = relative(root, path)
  return !isAbsolute(part) && part !== '..' && !part.startsWith('..' + sep)
}

export class RuntimeManager {
  private sessions = new Map<string, ConversationRuntime>()
  private active = new Map<string, string[]>()
  private waiting = new Map<string, { runId: string; cancel: () => void }>()
  private wake = new Set<() => void>()
  constructor(
    private protocolPath: string,
    private changed: () => void,
  ) {}

  private forChat(chat: Conversation) {
    let runtime = this.sessions.get(chat.id)
    if (!runtime) {
      runtime = new ConversationRuntime(
        new RuntimeSupervisor(),
        this.protocolPath,
        () => {
          chat.threadId = null
        },
        this.changed,
      )
      this.sessions.set(chat.id, runtime)
    }
    return runtime
  }

  get runningId() {
    return this.active.keys().next().value ?? null
  }
  statusFor(kernel: CodexKernel) {
    const states = [...this.sessions.values()].filter(s => s.kernel === kernel).map(s => s.status)
    return states.includes('ready') ? 'ready' : states.includes('failed') ? 'failed' : 'idle'
  }
  threadModel(chat: Conversation) {
    return this.sessions.get(chat.id)?.modelFor(chat.threadId, chat.installedModelOverride) ?? ''
  }
  async defaultModel(chat: Conversation) {
    if (chat.codexKernel !== 'installed') return ''
    const { cwd } = chat.environment
    return this.inspectInstalled(chat, session => session.readDefaultModel(cwd))
  }
  async installedModels(chat: Conversation) {
    if (chat.codexKernel !== 'installed') return []
    return this.inspectInstalled(chat, async session => (await session.listModels()).models)
  }
  private async inspectInstalled<T>(chat: Conversation, read: (session: AppServerSession) => Promise<T>) {
    const session = await this.sessions.get(chat.id)?.installedSession
    if (session) return read(session)

    // 未加载引擎时仅短暂查询配置，不创建线程或触发对话。
    const codexBinary = await installedCodex()
    const probe = new RuntimeSupervisor()
    const timer = setTimeout(() => void probe.stop(), config.transport.discoveryTimeoutMs)
    try {
      const rpc = await probe.start({ codexBinary, installed: true })
      const reader = new AppServerSession(rpc, this.protocolPath)
      await reader.initialize()
      return await read(reader)
    } finally {
      clearTimeout(timer)
      await probe.stop()
    }
  }
  prompt(id: string) {
    return this.sessions.get(id)?.pendingPrompt ?? null
  }
  targetFor(id?: string): RunTarget | null {
    if (!id) return null
    const pending = this.waiting.get(id)
    return pending
      ? { conversationId: id, runId: pending.runId }
      : (this.sessions.get(id)?.targetFor(id) ?? null)
  }
  states() {
    const states: Record<string, string> = {}
    for (const [id, session] of this.sessions) {
      if (this.waiting.has(id)) states[id] = '等待工作目录'
      else if (this.active.has(id))
        states[id] =
          session.pendingPrompt?.kind === 'questions'
            ? '待回答'
            : session.pendingPrompt
              ? '待审批'
              : session.queued.length
                ? '下轮已排队'
                : '执行中'
    }
    return states
  }
  busy(path: string) {
    const dir = realpathSync(path)
    return [...this.active.values()].flat().some((root) => contains(root, dir) || contains(dir, root))
  }
  async execute(...args: Parameters<ConversationRuntime['execute']>) {
    const [chat, settings, text, , , restore] = args
    if (this.targetFor(chat.id)) throw new Error('此对话已有运行中的回合')
    if (!isAbsolute(chat.environment.cwd)) throw new Error('请先设置工作目录')
    const dirs = [realpathSync(chat.environment.cwd), ...(settings.writableRoots ?? [])]
    if (dirs.slice(1).some(dir => realpathSync(dir) !== dir)) throw Error('目录已变化，请重新配置项目工作空间')
    const session = this.forChat(chat)
    while (dirs.some(dir => this.busy(dir))) {
      const resume = await new Promise<boolean>((resolve) => {
        const retry = () => resolve(true)
        this.wake.add(retry)
        this.waiting.set(chat.id, {
          runId: randomUUID(),
          cancel: () => {
            this.wake.delete(retry)
            resolve(false)
          },
        })
        this.changed()
      })
      this.waiting.delete(chat.id)
      if (!resume) {
        restore(text)
        this.changed()
        return
      }
    }
    this.active.set(chat.id, dirs)
    try {
      await session.execute(...args)
    } finally {
      this.active.delete(chat.id)
      const next = [...this.wake]
      this.wake.clear()
      next.forEach((fn) => fn())
      this.changed()
    }
  }
  async releaseChat(id: string) {
    const session = this.sessions.get(id)
    if (!session || this.targetFor(id)) return
    this.sessions.delete(id)
    await session.dispose()
  }
  warmup(chat: Conversation, settings: RuntimeSettings) {
    return this.forChat(chat).warmup(chat, settings)
  }
  private owner(target: RunTarget) {
    const runtime = this.sessions.get(target.conversationId)
    if (!runtime || this.waiting.has(target.conversationId)) throw new Error('当前回合尚未开始或已结束')
    return runtime
  }
  async steer(target: RunTarget, chat: Conversation, text: string) {
    await this.owner(target).steer(target, chat, text)
  }
  queueFor(id: string) {
    return this.sessions.get(id)?.queued.slice() ?? []
  }
  changeQueue(target: RunTarget, change: QueueChange) {
    this.owner(target).changeQueue(target, change)
  }
  async stop(target: RunTarget) {
    const pending = this.waiting.get(target.conversationId)
    if (pending?.runId === target.runId) return pending.cancel()
    await this.owner(target).stop(target)
  }
  answer(target: RunTarget, requestId: string, result: Record<string, unknown>) {
    this.owner(target).answer(target, requestId, result)
  }
  async dispose() {
    for (const entry of this.waiting.values()) entry.cancel()
    await Promise.all([...this.sessions.values()].map((runtime) => runtime.dispose()))
    this.sessions.clear()
  }
}

class ConversationRuntime {
  kernel: CodexKernel = 'custom'
  private session?: AppServerSession
  private processKey = ''
  private current?: Run
  private starting?: Promise<AppServerSession>
  private closing = false
  private failed = false

  constructor(
    private readonly supervisor: RuntimeSupervisor,
    private readonly protocolPath: string,
    private readonly resetThreads: () => void,
    private readonly changed: () => void,
  ) {}

  get status() {
    return this.session ? 'ready' : this.failed ? 'failed' : 'idle'
  }

  get installedSession() {
    return this.kernel === 'installed' ? this.session ?? this.starting : undefined
  }

  modelFor(threadId: string | null, override?: string) {
    return this.session?.modelFor(threadId, override)
  }

  get queued() {
    return this.current?.queued ?? []
  }

  changeQueue(target: RunTarget, change: QueueChange) {
    const run = this.requireRun(target)
    if (run.stopping) throw Error('回合正在停止')
    const queue = run.queued
    if (change.kind === 'add') {
      queue.push({ id: randomUUID(), text: change.text })
    } else {
      const index = queue.findIndex(item => item.id === change.id)
      if (index < 0) throw Error('这条消息已离开队列')
      if (change.kind === 'move' && (change.to < 0 || change.to >= queue.length)) throw Error('无效的队列位置')
      const [message] = queue.splice(index, 1)
      if (change.kind === 'move') queue.splice(change.to, 0, message)
    }
    this.changed()
  }

  targetFor(id?: string): RunTarget | null {
    const run = this.current
    return run && run.conversationId === id ? { conversationId: run.conversationId, runId: run.runId } : null
  }

  get pendingPrompt() {
    return this.session?.pendingPrompt ?? null
  }

  private requireRun(target: RunTarget) {
    const run = this.current
    if (!run || run.conversationId !== target.conversationId || run.runId !== target.runId) {
      throw new Error('回合已变更，请回到原对话')
    }
    return run
  }

  private prepare(chat: Conversation, settings: RuntimeSettings): Promise<AppServerSession> {
    if (this.closing) throw new Error('运行时正在退出')
    this.kernel = settings.kernel
    this.starting = initializing
      .then(() => this.connect(chat, settings))
      .finally(() => {
        this.starting = undefined
      })
    initializing = this.starting.then(
      () => {},
      () => {},
    )
    return this.starting
  }

  private async connect(chat: Conversation, settings: RuntimeSettings): Promise<AppServerSession> {
    const installed = settings.kernel === 'installed'
    const binary = installed ? await installedCodex() : settings.binary
    const env = chat.environment
    const provider = installed ? null : resolveCodexProvider(settings.providers, env.providerId)
    if (!installed) {
      if (!provider || !env.model) throw new Error('请先在「设置 → 模型配置」中添加并选择可用的模型')
      if (!hasKey(provider)) throw new Error('未配置 API Key')
      if (!binary || !settings.home) throw new Error('请配置自编译 Codex 和 CODEX_HOME')
    }
    const key = JSON.stringify([
      settings.kernel,
      binary,
      settings.home,
      provider?.id,
      provider?.baseUrl,
      provider?.defaultModel,
      settings.webSearch,
      provider?.envKey,
      provider?.apiKey,
      chat.origin,
      chat.workspaceId,
      chat.ownerId,
      env.project?.projectId,
      env.expertSkillRoots,
    ])
    if (this.session && this.processKey === key) return this.session
    await this.release()
    try {
      let rpc
      if (provider && !installed) {
        syncCodexHomeConfig({
          homePath: settings.home, providers: settings.providers, codexProvider: provider, webSearch: settings.webSearch,
        })
        rpc = await this.supervisor.start({
          codexBinary: binary, codexHome: settings.home, extraEnv: { [provider.envKey]: provider.apiKey },
        })
      } else {
        rpc = await this.supervisor.start({ codexBinary: binary, installed: true })
      }
      const session = new AppServerSession(rpc, this.protocolPath, settings.meeting,
        installed ? { webSearch: settings.webSearch } : undefined)
      session.onChanged = this.changed
      rpc.onClose(() => {
        if (this.session !== session) return
        this.session = undefined
        this.processKey = ''
        this.failed = true
        this.resetThreads()
        this.changed()
      })
      await session.initialize()
      if (rpc.isClosed) throw new Error('Codex 在初始化期间退出')
      this.processKey = key
      this.session = session
      this.failed = false
      return session
    } catch (error) {
      await this.release()
      this.failed = true
      throw error
    }
  }

  async warmup(chat: Conversation, settings: RuntimeSettings) {
    if (this.current || this.starting) throw new Error('运行时正忙')
    try {
      await this.prepare(chat, settings)
    } catch (error) {
      this.failed = true
      throw error
    } finally {
      this.changed()
    }
  }

  async execute(
    chat: Conversation,
    settings: RuntimeSettings,
    text: string,
    files: string[],
    prepareTurn: (input: string) => Promise<{
      context: string
      connectors?: AppServerSession['connectors']
      skills?: AppServerSession['skills']
    } | undefined>,
    restoreDraft: (text: string) => void,
  ) {
    if (this.current || this.closing) throw new Error('其他回合正在执行，请等待结束')
    const env = chat.environment
    if (!env.cwd || !isAbsolute(env.cwd)) throw new Error('请先设置工作目录')
    if (env.cwd === env.knowledgeBaseLabel) throw new Error('知识库路径不得顶替 cwd')
    const run: Run = { conversationId: chat.id, runId: randomUUID(), stopping: false, queued: [] }
    this.current = run
    this.changed()
    const initialRunId = run.runId
    let input: string | undefined = text
    try {
      await this.starting
      while (input !== undefined && !run.stopping) {
        const { context: project, skills, connectors } = await prepareTurn(input) ?? {}
        if (run.stopping) break
        const session = await this.prepare(chat, settings)
        if (run.stopping) break
        if (chat.connectorKey !== connectors?.key) chat.threadId = null
        chat.connectorKey = connectors?.key
        session.connectors = connectors
        if (skills?.key !== session.skills?.key) chat.threadId = null
        session.skills = skills
        session.approvalMode = chat.approvalMode ?? 'ask'
        chat.threadId = await session.bindThread(env, chat.threadId, chat.installedModelOverride)
        if (run.stopping) break
        const archived = files.length ? archiveChatFiles(env.cwd, chat.id, files) : []
        const additionalContext = buildAdditionalContext({
          interactiveReply: !settings.meeting,
          knowledgeBaseLabel: env.knowledgeBaseLabel,
          chatAttachments: archived.join('\n'),
          untrustedSnippets: project ? [{ key: settings.meeting ? 'meeting_transcript' : 'project_context', value: project }] : [],
        })
        if (skills?.manual.length) additionalContext.selected_skills = { kind: 'application', value: JSON.stringify(skills.manual) }
        chat.messages.push(createTimelineItem({ id: randomUUID(), kind: 'userText', text: input, paths: archived }))
        if (skills?.selected.length) chat.messages.push(createTimelineItem({
          id: randomUUID(), kind: 'status', text: '已加载技能 · ' + skills.selected.join('、'),
        }))
        if (chat.title === '新对话') chat.title = input.slice(0, 18) + (input.length > 18 ? '…' : '')
        this.changed()
        const response = session.runTurn({
          threadId: chat.threadId,
          cwd: env.cwd,
          writableRoots: settings.writableRoots,
          model: env.model,
          userText: input,
          messages: chat.messages,
          additionalContext,
        })
        input = undefined
        if ((await response) !== 'completed' || run.stopping) break
        files = []
        input = run.queued.shift()?.text
        if (input !== undefined) {
          run.runId = randomUUID()
          this.changed()
        } else chat.unreadRunId = run.runId
      }
    } finally {
      const unsent = run.queued.map(item => item.text)
      if (input && (run.stopping || run.runId !== initialRunId)) unsent.unshift(input)
      if (unsent.length) restoreDraft(unsent.join('\n'))
      this.current = undefined
      this.changed()
    }
  }

  async steer(target: RunTarget, chat: Conversation, text: string) {
    const run = this.requireRun(target)
    if (chat.id !== run.conversationId || run.stopping || !text.trim()) throw new Error('当前无法插话')
    try {
      if (!this.session || /\/(?:本地)?技能「/.test(text)) throw new Error('下一轮核验技能')
      await this.session.steerTurn(text)
    } catch {
      if (this.current !== run || run.runId !== target.runId || run.stopping) throw new Error('回合已结束')
      this.changeQueue(target, { kind: 'add', text })
      return
    }
    chat.messages.push(createTimelineItem({ id: randomUUID(), kind: 'userText', text }))
    this.changed()
  }

  async stop(target: RunTarget) {
    const run = this.requireRun(target)
    run.stopping = true
    await this.session?.interruptTurn()
  }

  answer(target: RunTarget, requestId: string, result: Record<string, unknown>) {
    this.requireRun(target)
    if (!this.session) throw new Error('审批已过期')
    this.session.submitPromptAnswer(requestId, result)
  }

  private async release() {
    this.session = undefined
    this.processKey = ''
    this.failed = false
    this.resetThreads()
    await this.supervisor.stop()
  }

  async dispose() {
    this.closing = true
    if (this.current) this.current.stopping = true
    try {
      await this.starting?.catch(() => {})
      await this.release()
    } finally {
      this.closing = false
      this.changed()
    }
  }
}
