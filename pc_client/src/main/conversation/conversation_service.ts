import { randomUUID } from 'node:crypto'
import { clearResidualRunning } from '../../core/local_store'
import type { Conversation, ConversationEnvironment } from '../../shared/models/conversation'
import { createTimelineItem } from '../../shared/models/message'
import type { ProjectService } from '../project/project_service'
import type { RuntimeManager } from '../runtime/runtime_manager'
import type { SettingsService } from '../settings/settings_service'
import type { WorkspaceService } from '../workspace/workspace_service'
import { resolveProject, restoreConversation } from './environment'

export class ConversationService {
  conversations: Conversation[] = []
  activeId: string | null = null
  private drafts = new Map<string, string>()

  constructor(
    private settings: SettingsService,
    private projects: ProjectService,
    private runtime: RuntimeManager,
    private workspace: WorkspaceService,
    private persist: () => void,
    private emit: () => void,
  ) {}

  get ownerId() {
    return this.projects.work.me ?? 'signed-out'
  }

  get visible() {
    return this.conversations.filter((chat) => this.owns(chat))
  }

  get composerDraft() {
    return this.drafts.get(this.activeId ?? '') ?? ''
  }

  load(data: Record<string, unknown>) {
    const saved = (data.conversations ?? []) as Parameters<typeof restoreConversation>[0][]
    this.conversations = clearResidualRunning(
      saved.map((chat) =>
        restoreConversation(
          chat,
          this.defaultEnvironment(),
          this.settings.cloudWorkspaceId,
          this.settings.cloudBaseUrl,
        ),
      ),
    )
    this.activeId =
      this.conversations.find((c) => c.id === data.activeId && this.owns(c))?.id ??
      this.conversations.find((c) => this.owns(c))?.id ??
      null
    const openPath = typeof data.openFilePath === 'string' ? data.openFilePath.trim() : ''
    const active = this.active() ?? this.createConversation()
    if ((active.id === data.activeId || !saved.length) && openPath && !active.openFilePath) {
      active.openFilePath = openPath
      this.persist()
    }
    this.activate(active)
  }

  restoreActive() {
    const chat = this.conversations.find((c) => this.owns(c))
    if (chat) this.activate(chat)
    else this.createConversation()
  }

  clearActive() {
    this.activeId = null
    this.drafts.clear()
    this.workspace.activate()
  }

  private owns(chat: Conversation) {
    return (
      chat.ownerId === this.ownerId &&
      chat.workspaceId === this.settings.cloudWorkspaceId &&
      chat.origin === this.settings.cloudBaseUrl
    )
  }

  private defaultEnvironment(): ConversationEnvironment {
    return {
      cwd: this.workspace.workDirectory,
      providerId: this.settings.activeProviderId,
      model: this.settings.selectedModel,
      knowledgeBaseLabel: '',
      expertSkillRoots: [],
    }
  }

  createConversation(projectId?: string, taskId?: string): Conversation {
    const project = projectId
      ? resolveProject(this.projects.work, this.ownerId, projectId, taskId).context
      : undefined
    const environment = this.defaultEnvironment()
    if (project) {
      environment.project = project
      environment.cwd =
        this.conversations.find(
          (chat) =>
            this.owns(chat) && chat.environment.project?.projectId === projectId && chat.environment.cwd,
        )?.environment.cwd ?? ''
    }
    const conv: Conversation = {
      id: randomUUID(),
      ownerId: this.ownerId,
      origin: this.settings.cloudBaseUrl,
      workspaceId: this.settings.cloudWorkspaceId,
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

  manageConversation(id: unknown, action: unknown, title?: unknown) {
    const chat = this.conversations.find((c) => c.id === id && this.owns(c))
    if (!chat) throw new Error('对话不可用')
    if (action === 'rename') {
      if (typeof title !== 'string' || !title.trim()) throw new Error('请输入对话名称')
      chat.title = title.trim().slice(0, 100)
    } else if (action === 'pin' || action === 'unpin') {
      chat.pinned = action === 'pin'
    } else if (action === 'delete') {
      if (this.runtime.targetFor(chat.id)) throw new Error('请等待对话执行结束后再删除')
      this.conversations = this.conversations.filter((c) => c !== chat)
      this.drafts.delete(chat.id)
      void this.runtime.releaseChat(chat.id)
      if (chat.id === this.activeId) {
        const next = this.conversations.find((c) => this.owns(c) && !c.archived)
        if (!next) return this.createConversation()
        this.activate(next)
      }
    } else throw new Error('无效的对话操作')
    this.persist()
    this.emit()
  }

  selectConversation(id: string): void {
    const chat = this.conversations.find((c) => c.id === id && this.owns(c))
    if (!chat) throw new Error('对话不可用')
    this.activate(chat)
    this.persist()
    this.emit()
  }

  private activate(chat: Conversation) {
    this.activeId = chat.id
    this.workspace.activate(chat)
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

  selectModel(model: string): void {
    const chat = this.active()
    if (!chat || this.runtime.targetFor(chat.id) || chat.environment.model === model) return
    chat.environment = { ...chat.environment, model }
    this.persist()
    this.emit()
  }

  active(): Conversation | undefined {
    return this.conversations.find((c) => c.id === this.activeId && this.owns(c))
  }

  update(data: Record<string, unknown>) {
    if (data.feedback && typeof data.feedback === 'object') {
      const { message, value } = data.feedback as { message: string; value: number }
      const item = this.requireActive(data.conversationId).messages.find(
        (m) => m.id === message && m.kind === 'assistantText',
      )
      if (!item || ![-1, 0, 1].includes(value)) throw Error('反馈目标已失效')
      item.feedback = value
    }
    if (data.chatEdit && typeof data.chatEdit === 'object') {
      const chat = this.requireActive(data.conversationId)
      const { title, pinned, archived, expert } = data.chatEdit as Record<string, unknown>
      if (typeof title === 'string' && title.trim()) chat.title = title.trim().slice(0, 100)
      if (typeof pinned === 'boolean') chat.pinned = pinned
      if (typeof archived === 'boolean') chat.archived = archived
      if (typeof expert === 'string') {
        if (this.runtime.targetFor(chat.id)) throw new Error('请等待本轮完成')
        const env = chat.environment
        const selected = this.projects.work.agents?.find((a) => a.id === expert)
        if (expert && (!selected || !env.project?.expertIds.includes(expert))) throw new Error('专家未授权')
        env.expertEmployeeId = selected?.id
        env.expertRole = selected?.role
        env.expertSystemPrompt = undefined
        env.expertSkillRoots = []
        chat.threadId = null
      }
    }
  }

  private async projectContext(chat: Conversation) {
    const project = chat.environment.project
    if (!project) return
    const work = await this.projects.currentWork()
    const current = resolveProject(work, chat.ownerId, project.projectId, project.taskId)
    if (JSON.stringify(current.context) !== JSON.stringify(project)) {
      throw new Error('项目配置已变更，请从项目中重新发起对话')
    }
    const env = chat.environment
    if (env.expertEmployeeId) {
      const expert = work.agents?.find((a) => a.id === env.expertEmployeeId)
      if (!expert || !current.context.expertIds.includes(expert.id)) throw Error('专家未授权，请重新选择')
      if (env.expertRole !== expert.role) {
        env.expertRole = expert.role
        chat.threadId = null
      }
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
        this.settings.runtimeSettings(),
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
        if (this.activeId === chat.id && this.workspace.openDocumentPath)
          this.workspace.loadDocument(chat, this.workspace.openDocumentPath)
        chat.updatedAt = new Date().toISOString()
        this.persist()
      }
      this.emit()
    }
  }
}
