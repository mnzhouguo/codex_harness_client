import { randomUUID } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { isAbsolute, relative, sep } from 'node:path'
import { buildAdditionalContext } from '../../core/additional_context_builder'
import { archiveChatFiles } from '../../core/chat_attachments'
import { resolveCodexProvider, syncCodexHomeConfig } from '../../core/llm_providers'
import type { Conversation, RunTarget } from '../../shared/models/conversation'
import { hasKey, type LlmProvider } from '../../shared/models/llm_provider'
import { createTimelineItem } from '../../shared/models/message'
import { AppServerSession } from './app_server_session'
import { RuntimeSupervisor } from './runtime_supervisor'

type RuntimeSettings = { binary: string; home: string; providers: LlmProvider[]; webSearch?: boolean; meeting?: boolean; writableRoots?: string[] }
type Run = RunTarget & { stopping: boolean; queued: string[] }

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
  get status() {
    const states = [...this.sessions.values()].map((s) => s.status)
    return states.includes('ready') ? 'ready' : states.includes('failed') ? 'failed' : 'idle'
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
              : session.queued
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

  get queued() {
    return this.current?.queued.length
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
    const { binary, home, providers } = settings
    const env = chat.environment
    const provider = resolveCodexProvider(providers, env.providerId)
    if (!provider || !env.model) throw new Error('请先在「设置 → 模型配置」中添加并选择可用的模型')
    if (!hasKey(provider)) throw new Error('未配置 API Key')
    if (!binary || !home) throw new Error('请配置自编译 Codex 和 CODEX_HOME')
    const key = JSON.stringify([
      binary,
      home,
      provider.id,
      provider.baseUrl,
      provider.defaultModel,
      settings.webSearch,
      provider.envKey,
      provider.apiKey,
      chat.origin,
      chat.workspaceId,
      chat.ownerId,
      env.project?.projectId,
      env.expertSkillRoots,
    ])
    if (this.session && this.processKey === key) return this.session
    await this.release()
    try {
      syncCodexHomeConfig({ homePath: home, providers, codexProvider: provider, webSearch: settings.webSearch })
      const rpc = await this.supervisor.start({
        codexBinary: binary,
        codexHome: home,
        extraEnv: { [provider.envKey]: provider.apiKey },
      })
      const session = new AppServerSession(rpc, this.protocolPath, settings.meeting)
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
    projectContext: (input: string) => Promise<string | undefined>,
    restoreDraft: (text: string) => void,
    getOntology?: () => AppServerSession["ontology"],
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
        const project = await projectContext(input)
        if (run.stopping) break
        const session = await this.prepare(chat, settings)
        if (run.stopping) break
        const ontology = getOntology?.()
        if (Boolean(chat.ontologyThread) !== Boolean(ontology) || (ontology && chat.ontologyProtocol !== 2)) chat.threadId = null
        chat.ontologyProtocol = ontology ? 2 : undefined
        chat.ontologyThread=Boolean(ontology)
        session.ontology=ontology
        session.approvalMode = chat.approvalMode ?? 'ask'
        chat.threadId = await session.bindThread(env, chat.threadId)
        if (run.stopping) break
        const archived = files.length ? archiveChatFiles(env.cwd, chat.id, files) : []
        const additionalContext = buildAdditionalContext({
          interactiveReply: !settings.meeting && !ontology,
          knowledgeBaseLabel: env.knowledgeBaseLabel,
          chatAttachments: archived.join('\n'),
          untrustedSnippets: project ? [{ key: settings.meeting ? 'meeting_transcript' : 'project_context', value: project }] : [],
        })
        chat.messages.push(createTimelineItem({ id: randomUUID(), kind: 'userText', text: input, paths: archived }))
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
        input = run.queued.shift()
        if (input !== undefined) {
          run.runId = randomUUID()
          this.changed()
        }
      }
    } finally {
      if (input && (run.stopping || run.runId !== initialRunId)) run.queued.unshift(input)
      if (run.queued.length) restoreDraft(run.queued.join('\n'))
      this.current = undefined
      this.changed()
    }
  }

  async steer(target: RunTarget, chat: Conversation, text: string) {
    const run = this.requireRun(target)
    if (chat.id !== run.conversationId || run.stopping || !text.trim()) throw new Error('当前无法插话')
    try {
      if (!this.session) throw new Error('正在准备回合')
      await this.session.steerTurn(text)
    } catch {
      if (this.current !== run || run.runId !== target.runId || run.stopping) throw new Error('回合已结束')
      run.queued.push(text)
      this.changed()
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
