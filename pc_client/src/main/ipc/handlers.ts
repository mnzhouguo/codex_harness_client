import { outputKey } from '../../shared/models/library'
import { IpcChannels, type IpcChannel } from '../../shared/ipc'
import type { AppStore } from '../app_store'

export type Handler = (...args: unknown[]) => unknown

export function registerHandlers(store: AppStore, handle: (channel: IpcChannel, fn: Handler) => void) {
  const { chats, workspace, settings, projects } = store
  handle(IpcChannels.ontologyApprove,(id,yes)=>{if(store.ontologyJob&&store.ontologyJob.id===id)store.ontologyJob.finish(yes===true)})
  handle(IpcChannels.stateGet, () => store.snapshot())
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
  handle(IpcChannels.settingsGet, () => store.snapshot())
  handle(IpcChannels.runtimeDetect, () => settings.detectCodexPaths().binary)
  handle(IpcChannels.runtimeStop, async () => {
    await store.stopRuntime()
    return store.snapshot()
  })
  handle(IpcChannels.settingsSave, async (patch) => {
    if (!patch || typeof patch !== 'object') throw new Error('参数无效')
    const data = patch as Record<string, unknown>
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
    store.commit()
    if (data.reloadRuntime === true) await store.startRuntime()
    return store.snapshot()
  })
  handle(IpcChannels.asrStart, (id, token) => store.meetings.start(id, token, settings.doubaoAsrApiKey))
  handle(IpcChannels.asrPcm, (pcm, token) => store.meetings.send(pcm, token))
  handle(IpcChannels.asrStop, (token) => store.meetings.stop(token))
  handle(IpcChannels.workList, async () => projects.refresh())
  handle(IpcChannels.workRequest, async (body) => {
    if (!body || typeof body !== 'object') throw new Error('参数无效')
    return store.requestWork(body as Record<string, unknown>)
  })
  handle(IpcChannels.brainstormSave, (input) => store.meetings.save(input, projects.work))
  handle(IpcChannels.brainstormSummarize, (id) => store.summarizeMeeting(id))
  handle(IpcChannels.brainstormPick, (id, index, selected) => store.meetings.pick(id, index, selected))
  handle(IpcChannels.modelSelect, (id, model) => {
    chats.requireActive(id)
    if (typeof model !== 'string') throw new Error('参数无效')
    chats.selectModel(model)
    return store.snapshot()
  })
}
