import { RuntimeSupervisor } from './runtime_supervisor'
import { AppServerSession } from './app_server_session'
import type { TimelineItem } from '../shared/models/message'
import type { TurnPrompt } from '../shared/models/turn_prompt'

export class CodexConversation {
  wireEvents: Array<Record<string, unknown>> = []
  onChanged?: () => void
  private session: AppServerSession | null = null
  turnRunning = false

  constructor(
    private readonly supervisor: RuntimeSupervisor,
    private readonly protocolPath: string,
  ) {}

  get pendingPrompt(): TurnPrompt | null {
    return this.session?.pendingPrompt ?? null
  }

  get isReady(): boolean {
    return this.session != null
  }

  get threadId(): string | null {
    return this.session?.currentThreadId ?? null
  }

  async ensureRuntime(opts: {
    codexBinary: string
    codexHome: string
    apiEnv: Record<string, string>
  }): Promise<void> {
    if (this.session) return
    this.wireEvents = []
    const rpc = await this.supervisor.start({
      codexBinary: opts.codexBinary,
      codexHome: opts.codexHome,
      extraEnv: opts.apiEnv,
    })
    const session = new AppServerSession(rpc, this.protocolPath)
    session.onChanged = () => {
      this.wireEvents = session.wireEvents
      this.onChanged?.()
    }
    await session.initialize()
    this.session = session
    this.onChanged?.()
  }

  async bindThread(opts: {
    cwd: string
    threadId?: string | null
    model?: string
    modelProvider?: string
    expertSystemPrompt?: string
    expertRole?: string
  }): Promise<string> {
    if (!this.session) throw new Error('runtime not started')
    this.session.expertSystemPrompt = opts.expertSystemPrompt
    this.session.expertRole = opts.expertRole
    this.session.setCwd(opts.cwd)
    if (opts.threadId) {
      try {
        await this.session.resumeThread(opts.threadId)
        return opts.threadId
      } catch {
        // 旧 thread 在本进程不可用时重建
      }
    }
    return this.session.startThread(opts)
  }

  async send(
    text: string,
    messages: TimelineItem[],
    additionalContext?: Record<string, Record<string, unknown>>,
    model?: string,
  ): Promise<TimelineItem[]> {
    if (!this.session?.currentThreadId) throw new Error('runtime not started')
    this.turnRunning = true
    this.onChanged?.()
    try {
      await this.session.runTurn({
        threadId: this.session.currentThreadId,
        userText: text,
        messages,
        additionalContext,
        model,
      })
    } finally {
      this.turnRunning = false
      this.wireEvents = this.session.wireEvents
      this.onChanged?.()
    }
    return messages
  }

  async stop(): Promise<void> {
    await this.session?.interruptTurn()
  }

  async steer(text: string): Promise<void> {
    await this.session?.steerTurn(text)
  }

  answerPrompt(result: Record<string, unknown>): void {
    this.session?.submitPromptAnswer(result)
  }

  async dispose(): Promise<void> {
    this.session?.close()
    this.session = null
    this.turnRunning = false
    await this.supervisor.stop()
  }
}
