import { readFileSync, writeFileSync } from 'node:fs'
import { IpcChannels, type IpcChannel } from '../shared/ipc'
import type { AppStore } from './app_store'

export type Handler = (...args: unknown[]) => unknown

export function registerHandlers(store: AppStore, handle: (channel: IpcChannel, fn: Handler) => void) {
  handle(IpcChannels.stateGet, () => store.snapshot())
  handle(IpcChannels.conversationCreate, (projectId, taskId) => {
    if (
      (projectId != null && typeof projectId !== 'string') ||
      (taskId != null && (!projectId || typeof taskId !== 'string'))
    )
      throw new Error('参数无效')
    store.createConversation(projectId ?? undefined, taskId ?? undefined)
    return store.snapshot()
  })
  handle(IpcChannels.conversationManage, (id, action, title) => {
    store.manageConversation(id, action, title)
    return store.snapshot()
  })
  handle(IpcChannels.conversationSelect, (id) => {
    if (typeof id !== 'string') throw new Error('参数无效')
    store.selectConversation(id)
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
    const chat = store.requireActive(value.conversationId)
    return { conversationId: chat.id, runId: value.runId }
  }
  handle(IpcChannels.conversationSend, (id, text, files) => {
    store.requireActive(id)
    if (typeof text !== 'string' || !Array.isArray(files) || files.some((p) => typeof p !== 'string')) {
      throw new Error('参数无效')
    }
    return store.sendUserMessage(text, files)
  })
  handle(IpcChannels.conversationSteer, (value, text) => {
    if (typeof text !== 'string') throw new Error('参数无效')
    const run = target(value)
    return store.runtime.steer(run, store.requireActive(run.conversationId), text)
  })
  handle(IpcChannels.conversationStop, (value) => store.runtime.stop(target(value)))
  handle(IpcChannels.promptAnswer, (value, requestId, result) => {
    if (typeof requestId !== 'string' || !result || typeof result !== 'object') throw new Error('参数无效')
    store.runtime.answer(target(value), requestId, result as Record<string, unknown>)
  })
  handle(IpcChannels.fileList, (id, path) => {
    store.requireActive(id)
    if (typeof path !== 'string') throw Error('目录无效')
    return store.listFiles(path)
  })
  handle(IpcChannels.fileRead, (id, path, encoding) => {
    store.requireActive(id)
    if (typeof path !== 'string') throw new Error('参数无效')
    return encoding === 'base64' ? store.readWorkspaceFileBase64(path) : store.readWorkspaceFile(path)
  })
  handle(IpcChannels.fileOpen, (id, path, line) => {
    store.requireActive(id)
    if (typeof path !== 'string') throw new Error('参数无效')
    store.openWorkspaceFile(path, typeof line === 'number' ? line : undefined)
    return store.snapshot()
  })
  handle(IpcChannels.fileSave, (id, path, contents) => {
    store.requireActive(id)
    if (typeof path !== 'string' || typeof contents !== 'string') throw new Error('参数无效')
    const file = store.resolveWorkspaceFile(path)
    if (store.runtime.busy(file)) throw new Error('工作目录正在执行任务，请稍后再保存')
    if (
      !store.openDocumentPath ||
      file !== store.resolveWorkspaceFile(store.openDocumentPath) ||
      readFileSync(file, 'utf8') !== store.openDocumentText
    )
      throw Error('文件已被其他操作修改，请复制保留草稿，重新打开并核对差异后保存')
    writeFileSync(file, contents, 'utf8')
    store.openDocumentText = contents
    return true
  })
  handle(IpcChannels.settingsGet, () => store.snapshot())
  handle(IpcChannels.runtimeStop, async () => {
    await store.stopRuntime()
    return store.snapshot()
  })
  handle(IpcChannels.settingsSave, async (patch) => {
    if (!patch || typeof patch !== 'object') throw new Error('参数无效')
    const data = patch as Record<string, unknown>
    if (data.conversationId != null) store.requireActive(data.conversationId)
    if (data.feedback && typeof data.feedback === 'object') {
      const { message, value } = data.feedback as { message: string; value: number }
      const item = store
        .requireActive(data.conversationId)
        .messages.find((m) => m.id === message && m.kind === 'assistantText')
      if (!item || ![-1, 0, 1].includes(value)) throw Error('反馈目标已失效')
      item.feedback = value
    }
    if (data.chatEdit && typeof data.chatEdit === 'object') {
      const chat = store.requireActive(data.conversationId)
      const { title, pinned, archived, expert } = data.chatEdit as Record<string, unknown>
      if (typeof title === 'string' && title.trim()) chat.title = title.trim().slice(0, 100)
      if (typeof pinned === 'boolean') chat.pinned = pinned
      if (typeof archived === 'boolean') chat.archived = archived
      if (typeof expert === 'string') {
        if (store.runtime.targetFor(chat.id)) throw new Error('请等待本轮完成')
        const env = chat.environment
        const selected = (store.work.agents as { id: string; role: string }[] | undefined)?.find(
          (a) => a.id === expert,
        )
        if (expert && (!selected || !env.project?.expertIds.includes(expert))) throw new Error('专家未授权')
        env.expertEmployeeId = selected?.id
        env.expertRole = selected?.role
        env.expertSystemPrompt = selected ? store.projectExpert() : undefined
        if (!env.project) env.expertSkillRoots = []
        chat.threadId = null
      }
    }
    if (data.consumeComposerDraft === true) {
      store.consumeDraft(store.requireActive(data.conversationId).id)
      return store.snapshot()
    }
    if (typeof data.workDirectory === 'string') store.setWorkDirectory(data.workDirectory)
    if (typeof data.selectGroup === 'string') store.selectGroup(data.selectGroup)
    if (typeof data.addLocalFolderGroup === 'string') store.addLocalFolderGroup(data.addLocalFolderGroup)
    if (data.createGroup && typeof data.createGroup === 'object') {
      const group = data.createGroup as { name?: unknown; parent?: unknown }
      store.createGroup(
        typeof group.name === 'string' ? group.name : '',
        typeof group.parent === 'string' ? group.parent : '',
      )
    }
    if (typeof data.codexBinaryPath === 'string') store.codexBinaryPath = data.codexBinaryPath
    if (typeof data.codexHomePath === 'string') store.codexHomePath = data.codexHomePath
    if (typeof data.narLibraryPath === 'string') store.narLibraryPath = data.narLibraryPath
    if (typeof data.doubaoAsrApiKey === 'string' && data.doubaoAsrApiKey !== '••••••••')
      store.doubaoAsrApiKey = data.doubaoAsrApiKey
    if (typeof data.autoStartRuntime === 'boolean') store.autoStartRuntime = data.autoStartRuntime
    if (typeof data.documentWidth === 'number') store.documentWidth = data.documentWidth
    if (typeof data.chipExpertEmployeeId === 'string')
      store.chipExpertEmployeeId = data.chipExpertEmployeeId.trim()
    if (typeof data.deviceCliPath === 'string') store.deviceCliPath = data.deviceCliPath.trim()
    if (typeof data.ohRootPath === 'string') store.ohRootPath = data.ohRootPath.trim()
    store.persist()
    if (data.reloadRuntime === true) await store.startRuntime()
    else store.emit()
    return store.snapshot()
  })
  handle(IpcChannels.asrStart, (id, token) => store.meetings.start(id, token, store.doubaoAsrApiKey))
  handle(IpcChannels.asrPcm, (pcm, token) => store.meetings.send(pcm, token))
  handle(IpcChannels.asrStop, (token) => store.meetings.stop(token))
  handle(IpcChannels.workList, async () => store.refreshWork())
  handle(IpcChannels.workRequest, async (body) => {
    if (!body || typeof body !== 'object') throw new Error('参数无效')
    return store.requestWork(body as Record<string, unknown>)
  })
  handle(IpcChannels.brainstormSave, (input) => store.meetings.save(input, store.work))
  handle(IpcChannels.brainstormSummarize, (id) => store.summarizeMeeting(id))
  handle(IpcChannels.brainstormPick, (id, index, selected) => store.meetings.pick(id, index, selected))
  handle(IpcChannels.modelSelect, (id, model) => {
    store.requireActive(id)
    if (typeof model !== 'string') throw new Error('参数无效')
    store.selectModel(model)
    return store.snapshot()
  })
}
