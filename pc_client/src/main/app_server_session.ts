import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { JsonRpcClient, type JsonRpcInbound } from '../core/json_rpc_client'
import { buildDeveloperInstructions } from '../core/developer_instructions'
import { createTimelineItem, type TimelineItem } from '../shared/models/message'
import type { TurnPrompt, TurnQuestion } from '../shared/models/turn_prompt'

export class AppServerSession {
  expertSystemPrompt?: string
  expertRole?: string
  pendingPrompt: TurnPrompt | null = null
  replyStreaming = false
  wireEvents: Array<Record<string, unknown>> = []
  onChanged?: () => void

  private initialized = false
  private threadId: string | null = null
  private activeTurnId: string | null = null
  private stopRequested = false
  private turnCwd = ''
  private messages: TimelineItem[] = []
  private cards = new Map<string, TimelineItem>()
  private turnDone: { resolve: () => void; reject: (e: Error) => void } | null = null
  private promptWait: { resolve: (v: Record<string, unknown>) => void } | null = null
  private unsub?: () => void

  get currentThreadId(): string | null {
    return this.threadId
  }

  setCwd(cwd: string): void {
    this.turnCwd = cwd
  }

  constructor(
    private readonly rpc: JsonRpcClient,
    private readonly protocolPath: string,
  ) {}

  async initialize(): Promise<void> {
    if (this.initialized) return
    this.unsub = this.rpc.onEvent((event) => this.onInbound(event))
    await this.rpc.request('initialize', {
      clientInfo: { name: 'pc_client', title: '企业 AI 空间', version: '0.3.0' },
      capabilities: { experimentalApi: true },
    })
    this.rpc.notify('initialized')
    this.initialized = true
  }

  async startThread(opts: {
    cwd: string
    model?: string
    modelProvider?: string
  }): Promise<string> {
    await this.initialize()
    this.turnCwd = opts.cwd
    const developerInstructions = this.developerInstructions()
    const params: Record<string, unknown> = {
      cwd: opts.cwd,
      approvalPolicy: 'on-request',
      sandbox: 'workspace-write',
      config: { 'windows.sandbox': 'unelevated' },
    }
    if (developerInstructions) params.developerInstructions = developerInstructions
    if (opts.model?.trim()) params.model = opts.model.trim()
    if (opts.modelProvider?.trim()) params.modelProvider = opts.modelProvider.trim()
    const result = await this.rpc.request('thread/start', params)
    const thread = result.thread as { id?: string } | undefined
    if (!thread?.id) throw new Error('thread/start 未返回 thread.id')
    this.threadId = thread.id
    return thread.id
  }

  async resumeThread(threadId: string): Promise<void> {
    await this.initialize()
    const developerInstructions = this.developerInstructions()
    const params: Record<string, unknown> = {
      threadId,
      sandbox: 'workspace-write',
      approvalPolicy: 'on-request',
      config: { 'windows.sandbox': 'unelevated' },
    }
    if (this.turnCwd) params.cwd = this.turnCwd
    if (developerInstructions) params.developerInstructions = developerInstructions
    await this.rpc.request('thread/resume', params)
    this.threadId = threadId
  }

  async runTurn(opts: {
    threadId: string
    userText: string
    messages: TimelineItem[]
    model?: string
    additionalContext?: Record<string, Record<string, unknown>>
  }): Promise<void> {
    await this.initialize()
    this.messages = opts.messages
    this.threadId = opts.threadId
    this.activeTurnId = null
    this.stopRequested = false
    this.cards.clear()
    this.replyStreaming = false
    const params: Record<string, unknown> = {
      threadId: opts.threadId,
      approvalPolicy: 'on-request',
      input: [{ type: 'text', text: opts.userText }],
    }
    if (this.turnCwd) {
      params.sandboxPolicy = {
        type: 'workspaceWrite',
        writableRoots: [this.turnCwd],
        networkAccess: true,
      }
    }
    if (opts.model?.trim()) params.model = opts.model.trim()
    if (opts.additionalContext) params.additionalContext = opts.additionalContext
    const started = await this.rpc.request('turn/start', params)
    this.noteTurn(started)
    await new Promise<void>((resolve, reject) => {
      this.turnDone = { resolve, reject }
    })
  }

  async steerTurn(text: string): Promise<void> {
    if (!this.threadId || !this.activeTurnId) throw new Error('no active turn to steer')
    await this.rpc.request('turn/steer', {
      threadId: this.threadId,
      expectedTurnId: this.activeTurnId,
      input: [{ type: 'text', text }],
    })
  }

  async interruptTurn(): Promise<void> {
    this.stopRequested = true
    this.answerPrompt({ decision: 'cancel' })
    if (!this.threadId || !this.activeTurnId) {
      this.finishTurn()
      return
    }
    await this.rpc.request('turn/interrupt', {
      threadId: this.threadId,
      turnId: this.activeTurnId,
    })
  }

  submitPromptAnswer(result: Record<string, unknown>): void {
    const kind = this.pendingPrompt?.kind
    if (kind === 'permissions') {
      const accept = result.decision === 'accept'
      this.answerPrompt({ permissions: accept ? this.pendingPrompt?.permissions ?? {} : {} })
      return
    }
    if (kind === 'questions') {
      this.answerPrompt({ answers: (result.answers as Record<string, unknown>) ?? {} })
      return
    }
    this.answerPrompt({ decision: String(result.decision ?? 'decline') })
  }

  close(): void {
    this.unsub?.()
    this.initialized = false
    this.answerPrompt({ decision: 'cancel' })
    this.turnDone?.reject(new Error('session closed'))
    this.turnDone = null
  }

  private developerInstructions(): string | null {
    const protocol = readFileSync(this.protocolPath, 'utf8')
    return buildDeveloperInstructions({
      expertSystemPrompt: this.expertSystemPrompt,
      expertRole: this.expertRole,
      protocol,
    })
  }

  private onInbound(event: JsonRpcInbound): void {
    this.wireEvents.push({ method: event.method, params: event.params, id: event.type === 'request' ? event.id : undefined })
    if (event.type === 'request') {
      void this.handleRequest(event.id, event.method, event.params)
      return
    }
    this.handleNotification(event.method, event.params)
  }

  private async handleRequest(id: unknown, method: string, params: Record<string, unknown>): Promise<void> {
    const prompt = this.promptFrom(method, params)
    if (!prompt) {
      this.rpc.respond(id, {})
      return
    }
    this.pendingPrompt = prompt
    this.onChanged?.()
    const result = await new Promise<Record<string, unknown>>((resolve) => {
      this.promptWait = { resolve }
    })
    this.pendingPrompt = null
    this.rpc.respond(id, result)
    this.onChanged?.()
  }

  private handleNotification(method: string, params: Record<string, unknown>): void {
    this.noteTurn(params)
    if (method === 'turn/started' && this.stopRequested) {
      void this.interruptTurn()
    }
    if (method === 'item/agentMessage/delta') {
      const itemId = String(params.itemId ?? params.id ?? '')
      const delta = String(params.delta ?? '')
      const card = this.ensureCard(itemId, 'assistantText')
      card.text += delta
      card.running = true
      this.replyStreaming = true
      this.onChanged?.()
      return
    }
    if (method === 'item/started' || method === 'item/completed') {
      const item = (params.item ?? params) as Record<string, unknown>
      this.applyItem(item, method === 'item/completed')
      this.onChanged?.()
      return
    }
    if (method === 'item/commandExecution/outputDelta') {
      const itemId = String(params.itemId ?? '')
      const card = this.ensureCard(itemId, 'command')
      card.text += String(params.delta ?? '')
      this.onChanged?.()
      return
    }
    if (method.includes('reasoning') && method.endsWith('delta')) {
      const itemId = String(params.itemId ?? 'reasoning')
      const card = this.ensureCard(itemId, 'reasoning')
      card.text += String(params.delta ?? '')
      this.onChanged?.()
      return
    }
    if (method === 'turn/completed') {
      this.replyStreaming = false
      for (const item of this.messages) item.running = false
      const status = String((params.turn as { status?: string } | undefined)?.status ?? '')
      if (status === 'interrupted') {
        this.messages.push(createTimelineItem({ id: `stop-${Date.now()}`, kind: 'status', text: '已停止' }))
      } else {
        const last = [...this.messages].reverse().find((m) => m.kind === 'assistantText')
        if (last && last.elapsedSeconds == null) {
          const started = Date.parse(last.createdAt)
          last.elapsedSeconds = Number.isFinite(started) ? Math.max(0, Math.round((Date.now() - started) / 1000)) : 0
        }
      }
      this.finishTurn()
      this.onChanged?.()
    }
  }

  private applyItem(item: Record<string, unknown>, completed: boolean): void {
    const id = String(item.id ?? '')
    const type = String(item.type ?? '')
    if (type === 'agentMessage') {
      const card = this.ensureCard(id, 'assistantText')
      if (typeof item.text === 'string' && item.text) card.text = item.text
      if (typeof item.phase === 'string') card.phase = item.phase
      card.running = !completed
      if (completed) this.replyStreaming = false
    } else if (type === 'commandExecution') {
      const card = this.ensureCard(id, 'command')
      card.title = String(item.command ?? card.title ?? '命令')
      card.text = String(item.aggregatedOutput ?? item.output ?? card.text)
      card.running = !completed
    } else if (type === 'fileChange') {
      const card = this.ensureCard(id, 'fileChange')
      const changes = item.changes
      if (Array.isArray(changes)) {
        card.paths = changes
          .map((c) => (c && typeof c === 'object' ? String((c as { path?: string }).path ?? '') : ''))
          .filter(Boolean)
      }
      card.running = !completed
    } else if (type === 'webSearch') {
      const card = this.ensureCard(id, 'command')
      const query = String(item.query ?? item.text ?? '')
      card.title = query ? `搜索 · ${query}` : '搜索'
      card.text = query
      card.running = !completed
    } else if (type === 'reasoning') {
      const card = this.ensureCard(id, 'reasoning')
      card.running = !completed
    }
  }

  private ensureCard(id: string, kind: TimelineItem['kind']): TimelineItem {
    const existing = this.cards.get(id)
    if (existing) return existing
    const card = createTimelineItem({ id: id || `${kind}-${this.cards.size}`, kind })
    this.cards.set(card.id, card)
    this.messages.push(card)
    return card
  }

  private promptFrom(method: string, params: Record<string, unknown>): TurnPrompt | null {
    if (method === 'item/commandExecution/requestApproval') {
      return {
        kind: 'command',
        title: '是否执行这条命令',
        detail: String(params.command ?? params.reason ?? 'Codex 请求执行一条命令'),
        questions: [],
        permissions: {},
      }
    }
    if (method === 'item/fileChange/requestApproval') {
      return {
        kind: 'file',
        title: '是否允许修改文件',
        detail: String(params.reason ?? 'Codex 请求写入工作区里的文件'),
        questions: [],
        permissions: {},
      }
    }
    if (method === 'item/permissions/requestApproval') {
      return {
        kind: 'permissions',
        title: '是否授予额外权限',
        detail: String(params.reason ?? 'Codex 请求超出当前沙箱的权限'),
        questions: [],
        permissions: (params.permissions as Record<string, unknown>) ?? {},
      }
    }
    if (method === 'item/tool/requestUserInput') {
      const questions: TurnQuestion[] = []
      const raw = params.questions
      if (Array.isArray(raw)) {
        for (const entry of raw) {
          if (!entry || typeof entry !== 'object') continue
          const q = entry as Record<string, unknown>
          questions.push({
            id: String(q.id ?? ''),
            header: String(q.header ?? ''),
            question: String(q.question ?? ''),
            options: Array.isArray(q.options)
              ? q.options.map((o) => String((o as { label?: string }).label ?? '')).filter(Boolean)
              : [],
          })
        }
      }
      return {
        kind: 'questions',
        title: '需要你回答',
        detail: questions[0]?.question ?? '',
        questions,
        permissions: {},
      }
    }
    return null
  }

  private answerPrompt(result: Record<string, unknown>): void {
    this.promptWait?.resolve(result)
    this.promptWait = null
  }

  private noteTurn(params: Record<string, unknown>): void {
    const turnId = params.turnId
    if (typeof turnId === 'string' && turnId) this.activeTurnId = turnId
    const turn = params.turn as { id?: string } | undefined
    if (turn?.id) this.activeTurnId = turn.id
  }

  private finishTurn(): void {
    this.turnDone?.resolve()
    this.turnDone = null
    this.activeTurnId = null
    this.stopRequested = false
  }
}

export function protocolFileFrom(root: string): string {
  return join(root, 'src', 'assets', 'prompts', 'protocol.txt')
}
