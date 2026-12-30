import { outputKey } from '../../shared/models/library'
import { IpcChannels, type IpcChannel } from '../../shared/ipc'
import type { AppStore } from '../app_store'
import type { LocalAction } from '../../shared/models/local_workspace'
import { resolveProject } from '../conversation/environment'
import { projectKey } from '../workspace/local_project'
import { installedCodex } from '../runtime/installed_codex'
import { projectDocuments, type ShareDocument } from '../meeting/share_documents'
import { meetingUrl } from '../meeting/project_meeting'

export type Handler = (...args: unknown[]) => unknown

export function registerHandlers(store: AppStore, handle: (channel: IpcChannel, fn: Handler) => void,
  openMeeting?: (url: string, documents: () => ShareDocument[]) => Promise<void>) {
  const { chats, workspace, settings, projects } = store
  handle(IpcChannels.ontologyApprove,(id,yes)=>{if(store.ontologyJob&&store.ontologyJob.id===id)store.ontologyJob.finish(yes===true)})
  handle(IpcChannels.stateGet, () => store.snapshot())
  handle(IpcChannels.localWorkspace, (id, input) => {
    if (typeof id !== 'string') throw Error('无效的项目')
    const { context } = resolveProject(projects.work, chats.ownerId, id)
    const key = projectKey(settings.cloudBaseUrl, settings.cloudWorkspaceId, chats.ownerId, id)
    if (input != null) {
      const action = input as LocalAction
      if (action.op === 'roomDirectory') {
        workspace.local.update(key, action)
        return workspace.local.inspect(key)
      }
      if (action.op === 'default' && action.cloudExpert &&
          (action.expert || !context.expertIds.includes(action.cloudExpert) ||
            !projects.work.agents?.some(a => a.id === action.cloudExpert))) throw Error('专家未授权')
      const related = chats.visible.filter(chat => chat.environment.project?.projectId === id)
      if (related.some(chat => store.runtime.targetFor(chat.id))) throw Error('请等待本项目的对话执行完成')
      const config = workspace.local.update(key, action)
      for (const chat of related) {
        const env = chat.environment
        if (!config.items.some(i => i.kind === 'experts' && i.name === env.localExpert)) delete env.localExpert
        chat.threadId = null
        if (chat === chats.active() && chat.openFilePath) workspace.activate(chat)
      }
      store.commit()
    }
    return workspace.local.inspect(key)
  })
  handle(IpcChannels.conversationCreate, (projectId, taskId) => {
    if (
      (projectId != null && typeof projectId !== 'string') ||
      (taskId != null && (!projectId || typeof taskId !== 'string'))
    )
      throw new Error('参数无效')
    chats.createConversation(projectId ?? undefined, taskId ?? undefined)
    return store.snapshot()
  })
  handle(IpcChannels.conversationManage, (id, action, title) => {
    chats.manageConversation(id, action, title)
    return store.snapshot()
  })
  handle(IpcChannels.conversationSelect, (id) => {
    if (typeof id !== 'string') throw new Error('参数无效')
    chats.selectConversation(id)
    return store.snapshot()
  })
  const target = (value: unknown) => {
    if (
      !value ||
      typeof value !== 'object' ||
      !('conversationId' in value) ||
      !('runId' in value) ||
      typeof value.runId !== 'string'
    )
      throw new Error('缺少回合标识')
    const chat = chats.requireActive(value.conversationId)
    return { conversationId: chat.id, runId: value.runId }
  }
  handle(IpcChannels.conversationSend, (id, text, files) => {
    chats.requireActive(id)
    if (typeof text !== 'string' || !Array.isArray(files) || files.some((p) => typeof p !== 'string')) {
      throw new Error('参数无效')
    }
    return chats.sendUserMessage(text, files)
  })
  handle(IpcChannels.conversationSteer, (value, text) => {
    if (typeof text !== 'string') throw new Error('参数无效')
    const run = target(value)
    return store.runtime.steer(run, chats.requireActive(run.conversationId), text)
  })
  handle(IpcChannels.conversationQueue, (value, change) => {
    const run = target(value)
    if (!change || typeof change !== 'object' || !('kind' in change)) throw Error('缺少排队操作')
    if (change.kind === 'add' && 'text' in change && typeof change.text === 'string' && change.text.trim())
      return store.runtime.changeQueue(run, { kind: 'add', text: change.text })
    if ('id' in change && typeof change.id === 'string') {
      if (change.kind === 'remove') return store.runtime.changeQueue(run, { kind: 'remove', id: change.id })
      if (change.kind === 'move' && 'to' in change && typeof change.to === 'number' && Number.isInteger(change.to))
        return store.runtime.changeQueue(run, { kind: 'move', id: change.id, to: change.to })
    }
    throw Error('无效的排队操作')
  })
  handle(IpcChannels.conversationStop, (value) => store.runtime.stop(target(value)))
  handle(IpcChannels.promptAnswer, (value, requestId, result) => {
    if (typeof requestId !== 'string' || !result || typeof result !== 'object') throw new Error('参数无效')
    store.runtime.answer(target(value), requestId, result as Record<string, unknown>)
  })
  handle(IpcChannels.libraryOutputs, async () => {
    const scope = projects.scope
    const files = await workspace.outputs(chats.visible)
    return projects.scope === scope ? files : []
  })
  handle(IpcChannels.fileList, (id, path) => {
    const chat = chats.requireActive(id)
    if (typeof path !== 'string') throw Error('目录无效')
    return workspace.listFiles(chat, path)
  })
  handle(IpcChannels.fileRead, (id, path, encoding) => {
    const chat = chats.requireActive(id)
    if (typeof path !== 'string') throw new Error('参数无效')
    return encoding === 'base64'
      ? workspace.readWorkspaceFileBase64(chat, path)
      : workspace.readWorkspaceFile(chat, path)
  })
  handle(IpcChannels.fileOpen, (id, path) => {
    const chat = chats.requireActive(id)
    if (typeof path !== 'string') throw new Error('参数无效')
    const resolved = workspace.openWorkspaceFile(chat, path)
    if (resolved) projects.visit(outputKey(chat.id, resolved))
    store.commit()
    return store.snapshot()
  })
  handle(IpcChannels.fileSave, (id, path, contents) => {
    const chat = chats.requireActive(id)
    if (typeof path !== 'string' || typeof contents !== 'string') throw new Error('参数无效')
    return workspace.saveFile(chat, path, contents)
  })
  handle(IpcChannels.modelProbe, (input) => settings.probe(input))
  handle(IpcChannels.settingsGet, () => store.snapshot())
  handle(IpcChannels.runtimeDetect, kernel => kernel === 'installed' ? installedCodex() : settings.detectCodexPaths().binary)
  handle(IpcChannels.runtimeDefaultModel, id => store.runtime.defaultModel(chats.requireActive(id)).catch(() => ''))
  handle(IpcChannels.runtimeModels, id => chats.listInstalledModels(id))
  handle(IpcChannels.runtimeStop, async () => {
    await store.stopRuntime()
    return store.snapshot()
  })
  handle(IpcChannels.settingsSave, async (patch) => {
    if (!patch || typeof patch !== 'object') throw new Error('参数无效')
    const data = patch as Record<string, unknown>
    if ('cloudBaseUrl' in data) throw Error('团队服务地址由部署配置统一管理')
    if (data.codexKernel === 'installed') await installedCodex()
    const switching = 'codexKernel' in data && data.codexKernel !== settings.codexKernel
    if ((switching || data.provider || data.ontology || typeof data.webSearch === 'boolean') &&
        (store.runtime.runningId || store.ontologyJob)) throw Error('请等待正在执行的任务结束')
    if (data.conversationId != null) chats.requireActive(data.conversationId)
    chats.update(data)
    if (data.consumeComposerDraft === true) {
      chats.consumeDraft(chats.requireActive(data.conversationId).id)
      return store.snapshot()
    }
    const active = chats.active()
    if (typeof data.workDirectory === 'string') workspace.setWorkDirectory(active, data.workDirectory)
    if (typeof data.selectGroup === 'string') workspace.selectGroup(active, data.selectGroup)
    if (typeof data.addLocalFolderGroup === 'string') workspace.selectGroup(active, data.addLocalFolderGroup)
    if (data.createGroup && typeof data.createGroup === 'object') {
      const group = data.createGroup as { name?: unknown; parent?: unknown }
      workspace.createGroup(
        active,
        typeof group.name === 'string' ? group.name : '',
        typeof group.parent === 'string' ? group.parent : '',
      )
    }
    settings.update(data)
    if (switching) chats.syncDraftKernels()
    if (data.provider) {
      if (active && active.codexKernel !== 'installed' && (!active.messages.length || !active.environment.providerId)) {
        active.environment.providerId = settings.activeProviderId
        active.environment.model = settings.selectedModel
        active.threadId = null
      }
      for (const chat of chats.conversations) {
        if (chat.codexKernel !== 'installed' && chat.environment.providerId === (data.provider as { id?: string }).id) chat.threadId = null
      }
    }
    store.commit()
    if (data.reloadRuntime === true && active?.codexKernel === settings.codexKernel) await store.startRuntime()
    return store.snapshot()
  })
  handle(IpcChannels.asrStart, (id, token) => store.meetings.start(id, token, settings.doubaoAsrApiKey))
  handle(IpcChannels.asrPcm, (pcm, token) => store.meetings.send(pcm, token))
  handle(IpcChannels.asrStop, (token) => store.meetings.stop(token))
  handle(IpcChannels.workList, async () => projects.refresh())
  handle(IpcChannels.meetingOpen, async (scope, project, invite) => {
    const url = await meetingUrl(store, scope, project, invite)
    if (!openMeeting) return url
    await openMeeting(url, () => projectDocuments(store, String(scope), String(project)))
    return null
  })
  handle(IpcChannels.workRequest, async (body) => {
    if (!body || typeof body !== 'object') throw new Error('参数无效')
    return store.requestWork(body as Record<string, unknown>)
  })
  handle(IpcChannels.brainstormSave, (input) => store.meetings.save(input, projects.work))
  handle(IpcChannels.brainstormSummarize, (id) => store.summarizeMeeting(id))
  handle(IpcChannels.brainstormPick, (id, index, selected) => store.meetings.pick(id, index, selected))
  handle(IpcChannels.modelSelect, (id, model, installed) => {
    chats.requireActive(id)
    if (typeof model !== 'string') throw new Error('参数无效')
    chats.selectModel(model, installed === true)
    return store.snapshot()
  })
}
