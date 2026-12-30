import { config } from '../core/client_config'
import { modelsForProvider, findProvider } from '../core/llm_providers'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { LocalStore, appRootDir } from '../core/local_store'
import { collectDeliveredFiles } from '../core/file_delivery'
import type { AppSnapshot } from '../shared/app_snapshot'
import { SessionService, type SessionStorage } from './account/session_service'
import { ConversationService } from './conversation/conversation_service'
import { projectChatView } from './conversation/environment'
import { Brainstorms } from './meeting/brainstorms'
import { summarizeMeeting } from './meeting/meeting_service'
import { ProjectService } from './project/project_service'
import type { TeamClient, WorkData } from './project/team_client'
import { RuntimeManager } from './runtime/runtime_manager'
import { SettingsService } from './settings/settings_service'
import { WorkspaceService } from './workspace/workspace_service'

function resolveProtocolPath(): string {
  const candidates = [
    join(__dirname, '../../src/assets/prompts/protocol.txt'),
    join(process.cwd(), 'src/assets/prompts/protocol.txt'),
    join(process.cwd(), 'pc_client/src/assets/prompts/protocol.txt'),
  ]
  return candidates.find((p) => existsSync(p)) ?? candidates[0]
}

export class AppStore {
  readonly settings: SettingsService
  private legacy?: LocalStore
  private encrypted: boolean
  readonly projects: ProjectService
  readonly runtime: RuntimeManager
  readonly workspace: WorkspaceService
  readonly chats: ConversationService
  readonly meetings: Brainstorms
  private sessions: SessionService
  private store: LocalStore
  private protocolPath: string
  ontologyJob?:{id:string;message:string;finish:(approved:boolean)=>void}
  onChanged?: () => void

  constructor(
    opts: {
      storeRoot?: string
      browser?: boolean
      protocolPath?: string
      safeStorage?: SessionStorage
      createAssetWorker?: TeamClient['createAssetWorker']
    } = {},
  ) {
    const root = opts.storeRoot ?? appRootDir()
    const changed = () => this.onChanged?.()
    this.settings = new SettingsService(opts.safeStorage)
    this.encrypted = !!opts.safeStorage
    this.store = LocalStore.open(opts.browser ? config.storage.browser : config.storage.desktop, root)
    if (!opts.browser) this.legacy = LocalStore.open(config.storage.legacy, root)
    this.protocolPath = opts.protocolPath ?? resolveProtocolPath()
    this.runtime = new RuntimeManager(this.protocolPath, changed)
    this.workspace = new WorkspaceService(this.runtime, root)
    this.sessions = new SessionService(opts.safeStorage, root)
    this.projects = new ProjectService(
      this.settings,
      this.sessions,
      root,
      opts.createAssetWorker,
      changed,
      () => this.expireSession(),
      this.workspace.local,
    )
    this.chats = new ConversationService(
      this.settings,
      this.projects,
      this.runtime,
      this.workspace,
      () => this.persist(),
      changed,
    )
    this.meetings = new Brainstorms(
      LocalStore.open('brainstorms.json', root),
      () => (this.projects.work.account ? this.projects.scope : ''),
      changed,
    )
  }

  load() {
    const stored = this.store.read()
    const legacy = stored === null ? this.legacy?.read() : null
    const data = JSON.parse(stored ?? legacy ?? '{}')
    this.settings.load(data)
    this.workspace.load(data)
    const session = this.sessions.restore(this.settings.cloudBaseUrl)
    if (session) {
      this.settings.cloudWorkspaceId = session.space
      void this.projects.attach(session.client, session.work, true).then(() => this.onChanged?.())
    }
    this.chats.load(data)
    this.meetings.load()
    if (legacy && this.encrypted) this.persist()
  }

  persist() {
    this.store.write(
      JSON.stringify({
        ...this.settings.serialize(),
        conversations: this.chats.conversations,
        activeId: this.chats.activeId,
        workDirectory: this.workspace.workDirectory,
        groups: this.workspace.groups,
      }),
    )
  }

  commit() {
    this.persist()
    this.onChanged?.()
  }

  snapshot(): AppSnapshot {
    const { chats, workspace, settings, runtime } = this
    const active = chats.active()
    const installed = (active?.codexKernel ?? settings.codexKernel) === 'installed'
    const providerId = installed ? '' : active?.environment.providerId ?? settings.activeProviderId
    const target = runtime.targetFor(active?.id)
    const conversations = chats.visible
    return {
      ontologyJob:this.ontologyJob?{id:this.ontologyJob.id,message:this.ontologyJob.message}:undefined,
      conversations: conversations.map(chat => chat === active ? projectChatView(chat, this.projects.work) : chat),
      activeId: chats.activeId,
      workDirectory: workspace.workDirectory,
      groups: workspace.listGroups(conversations, active),
      llmProviders: settings.llmProviders.map((p) => ({ ...p, apiKey: p.apiKey ? '••••••••' : '' })),
      activeProviderId: providerId,
      selectedModel: installed ? '' : active?.environment.model ?? settings.selectedModel,
      installedThreadModel: installed && active ? runtime.threadModel(active) : '',
      modelCatalog: modelsForProvider(findProvider(settings.llmProviders, providerId), []),
      defaultProviderId: settings.activeProviderId,
      webSearch: settings.webSearch,
      searchAllowed: config.policy.allowWebSearch,
      encryptedStorage: this.encrypted,
      ontology: settings.ontology,
      openDocumentPath: workspace.openDocumentPath,
      openDocumentText: workspace.openDocumentText,
      deliveryError: workspace.deliveryError,
      composerDraft: chats.composerDraft,
      turnRunning: !!target,
      runTarget: target,
      runningId: runtime.runningId,
      runStates: runtime.states(),
      queuedMessages: target ? runtime.queueFor(target.conversationId) : [],
      pendingPrompt: target ? runtime.prompt(target.conversationId) : null,
      deliveredFiles: collectDeliveredFiles(
        active?.messages ?? [],
        active?.environment.cwd,
        workspace.openDocumentPath ?? undefined,
      ),
      cloudBaseUrl: settings.cloudBaseUrl,
      cloudWorkspaceId: settings.cloudWorkspaceId,
      brainstorms: this.meetings.list(),
      doubaoAsrApiKey: settings.doubaoAsrApiKey ? '••••••••' : '',
      work: this.projects.work,
      localWorkspace: workspace.local.forChat(active),
      personal: this.projects.personalAssets,
      codexBinaryPath: settings.codexBinaryPath,
      codexKernel: settings.codexKernel,
      codexHomePath: settings.codexHomePath,
      autoStartRuntime: settings.autoStartRuntime,
      queueFollowUps: settings.queueFollowUps,
      runtimeStatus: runtime.statusFor(settings.codexKernel),
      documentWidth: settings.documentWidth,
    }
  }

  summarizeMeeting(id: unknown) {
    return summarizeMeeting(
      this.meetings,
      id,
      this.chats.ownerId,
      this.settings,
      this.runtime,
      this.protocolPath,
    )
  }

  private expireSession() {
    this.meetings.disconnect()
    this.chats.clearActive()
    this.sessions.clear()
    void this.runtime.dispose()
    this.onChanged?.()
  }

  async requestWork(body: WorkData) {
    if (body.op !== 'login' && body.op !== 'logout') return this.projects.request(body)
    if (this.runtime.runningId) throw Error('请先停止进行中的对话')
    if (body.op === 'login' && this.projects.work.account) return this.projects.work
    const session = body.op === 'login' ? await this.sessions.login(this.settings.cloudBaseUrl, body) : null
    await this.runtime.dispose()
    this.meetings.disconnect()
    this.chats.clearActive()
    if (session) {
      this.settings.cloudWorkspaceId = session.space
      await this.projects.attach(session.client, session.work)
    } else {
      this.sessions.clear()
      this.projects.logout()
    }
    this.chats.restoreActive()
    this.commit()
    return this.projects.work
  }

  async startRuntime(): Promise<boolean> {
    const chat = this.chats.active()
    if (!chat || (chat.codexKernel !== 'installed' && !chat.environment.providerId)) return false
    try {
      await this.runtime.warmup(chat, this.settings.runtimeSettings(chat.codexKernel))
      return true
    } catch (error) {
      console.error('运行时初始化失败', error)
      return false
    }
  }

  async stopRuntime() {
    this.meetings.disconnect()
    await this.runtime.dispose()
    this.commit()
  }

  async dispose() {
    this.onChanged = undefined
    this.projects.close()
    this.meetings.disconnect()
    await this.runtime.dispose()
  }
}
