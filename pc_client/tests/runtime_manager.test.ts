import { mkdirSync, mkdtempSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { testProviders } from './fixtures/providers'
import { JsonRpcClient } from '../src/core/json_rpc_client'
import { AppStore } from '../src/main/app_store'
import { registerHandlers, type Handler } from '../src/main/ipc/handlers'
import { RuntimeSupervisor } from '../src/main/runtime/runtime_supervisor'
import * as installed from '../src/main/runtime/installed_codex'
import { IpcChannels } from '../src/shared/ipc'
import { createTimelineItem } from '../src/shared/models/message'
import { resolveProject } from '../src/main/conversation/environment'
import type { LocalAction, WorkspaceDetails } from '../src/shared/models/local_workspace'

const roots: string[] = []
afterEach(() => {
  vi.restoreAllMocks()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'chat-test-'))
  roots.push(root)
  const store = new AppStore({ storeRoot: root })
  const provider = { ...testProviders()[0], apiKey: 'test-secret' }
  writeFileSync(join(root, 'desktop-state-v3.json'), JSON.stringify({ llmProviders: [provider], activeProviderId: provider.id }))
  store.load()
  store.settings.codexBinaryPath = 'fake'
  store.settings.codexHomePath = root
  store.workspace.setWorkDirectory(store.chats.active()!, root)
  const handlers = new Map<string, Handler>()
  registerHandlers(store, (key, fn) => handlers.set(key, fn))
  const calls: string[] = []
  const requests: { method: string; params: Record<string, unknown> }[] = []
  const push = (msg: unknown) => rpc.push(JSON.stringify(msg) + '\n')
  const rpc = new JsonRpcClient((line) => {
    const { method, id, params } = JSON.parse(line)
    calls.push(method)
    if (!method || !id) return
    requests.push({ method, params })
    if (method === 'model/list') return push({ id, result: { data: [{ model: 'local-choice' }] } })
    push({ id, result: { thread: { id: 'thread-A' }, turn: { id: 'turn-A' }, model: 'reported-model',
      config: { model: 'default-model', privateValue: 'not-for-renderer' } } })
  })
  vi.spyOn(RuntimeSupervisor.prototype, 'start').mockResolvedValue(rpc)
  return { root, store, handlers, calls, requests, push, rpc }
}

it('persists only successful completions and ignores stale read receipts', async () => {
  const { root, store, calls, push, handlers } = setup()
  const conversationId = store.chats.active()!.id
  const result = store.chats.sendUserMessage('后台完成')
  const { runId } = store.snapshot().runTarget!
  await vi.waitFor(() => expect(calls).toContain('turn/start'))
  store.chats.createConversation()
  push({ method: 'turn/completed', params: { threadId: 'thread-A', turn: { id: 'turn-A', status: 'completed' } } })
  await result
  const restored = new AppStore({ storeRoot: root })
  restored.load()
  expect(restored.chats.visible.find(c => c.id === conversationId)?.unreadRunId).toBe(runId)
  store.chats.selectConversation(conversationId)
  const read = (readRunId: string) => handlers.get(IpcChannels.settingsSave)!({ conversationId, readRunId })
  await read('older')
  expect(store.chats.active()?.unreadRunId).toBe(runId)
  await read(runId)
  restored.load()
  expect(restored.chats.active()?.unreadRunId).toBeUndefined()
})

it('persists bookmarks only for prompts in the active conversation', async () => {
  const { root, store, handlers } = setup()
  const chat = store.chats.active()!
  chat.messages.push(createTimelineItem({ kind: 'userText', id: 'q' }), createTimelineItem({ kind: 'assistantText', id: 'a' }))
  const bookmark = (message: string, value: boolean) =>
    handlers.get(IpcChannels.settingsSave)!({ conversationId: chat.id, bookmark: { message, value } })
  await bookmark('q', true)
  const restored = new AppStore({ storeRoot: root })
  restored.load()
  expect(restored.chats.active()?.messages[0].bookmarked).toBe(true)
  await expect(bookmark('a', true)).rejects.toThrow('书签目标已失效')
  await bookmark('q', false)
  expect(chat.messages[0].bookmarked).toBe(false)
  store.chats.createConversation()
  await expect(bookmark('q', true)).rejects.toThrow('已切换对话')
})

it('reads the installed default without a turn, reuses a warm session and ignores custom chats', async () => {
  const { store, handlers, calls } = setup()
  vi.spyOn(installed, 'installedCodex').mockResolvedValue('local.exe')
  const id = store.chats.active()!.id
  const read = handlers.get(IpcChannels.runtimeDefaultModel)!
  expect(await read(id)).toBe('')
  expect(calls).toEqual([])
  await handlers.get(IpcChannels.settingsSave)!({ codexKernel: 'installed' })
  expect(await read(id)).toBe('default-model')
  expect(store.snapshot().runtimeStatus).toBe('idle')
  await store.startRuntime()
  expect(await read(id)).toBe('default-model')
  expect(RuntimeSupervisor.prototype.start).toHaveBeenCalledTimes(2)
  expect(calls).toEqual(['initialize', 'initialized', 'config/read', 'initialize', 'initialized', 'config/read'])
  expect(JSON.stringify(store.snapshot())).not.toContain('not-for-renderer')
  expect(JSON.stringify(store.chats.active())).not.toContain('default-model')
})

it('keeps installed choices scoped to one chat, including reload, running turns and reset', async () => {
  const { store, handlers, root, push, requests } = setup()
  vi.spyOn(installed, 'installedCodex').mockResolvedValue('local.exe')
  const list = handlers.get(IpcChannels.runtimeModels)!
  const select = handlers.get(IpcChannels.modelSelect)!
  const chat = store.chats.active()!
  const custom = chat.environment.model
  expect(await list(chat.id)).toEqual([])
  await handlers.get(IpcChannels.settingsSave)!({ codexKernel: 'installed' })
  expect(await list(chat.id)).toEqual(['local-choice'])
  expect(() => select(chat.id, 'unknown', true)).toThrow('可用模型')
  select(chat.id, 'local-choice', true)
  expect(chat.environment.model).toBe(custom)
  const pending = store.chats.sendUserMessage('只对当前对话生效')
  await vi.waitFor(() => expect(requests.at(-1)?.method).toBe('turn/start'))
  select(chat.id, '', true)
  expect(chat.installedModelOverride).toBe('local-choice')
  expect(requests.slice(-2)).toMatchObject([
    { method: 'thread/start', params: { model: 'local-choice' } },
    { method: 'turn/start', params: { model: 'local-choice' } },
  ])
  push({ method: 'turn/completed', params: { threadId: 'thread-A', turn: { id: 'turn-A', status: 'completed' } } })
  await pending
  expect(store.snapshot().installedThreadModel).toBe('reported-model')
  const draft = store.chats.createConversation()
  expect(draft.installedModelOverride).toBeUndefined()
  expect(() => select(chat.id, '', true)).toThrow('已切换对话')
  await list(draft.id)
  select(draft.id, 'local-choice', true)
  await handlers.get(IpcChannels.settingsSave)!({ codexKernel: 'custom' })
  expect(draft.installedModelOverride).toBeUndefined()
  const next = new AppStore({ storeRoot: root })
  next.load()
  next.chats.selectConversation(chat.id)
  expect(next.chats.active()?.installedModelOverride).toBe('local-choice')
  store.chats.selectConversation(chat.id)
  select(chat.id, '', true)
  expect(chat.installedModelOverride).toBeUndefined()
  expect(chat.threadId).toBe('thread-A')
  expect(store.snapshot().installedThreadModel).toBe('')
})

it('switches drafts only, leaves both histories bound and sends no model overrides to installed Codex', async () => {
  const { store, handlers, root, push, requests } = setup()
  vi.spyOn(installed, 'installedCodex').mockResolvedValue('local.exe')
  const save = handlers.get(IpcChannels.settingsSave)!
  const original = store.chats.active()!
  store.chats.selectModel('custom-choice')
  const complete = async (text: string) => {
    const offset = requests.length
    const pending = store.chats.sendUserMessage(text)
    await vi.waitFor(() => expect(requests.at(-1)?.method === 'turn/start' && requests.length > offset).toBe(true))
    push({ method: 'turn/completed', params: { threadId: 'thread-A', turn: { id: 'turn-A', status: 'completed' } } })
    await pending
    return requests.slice(offset).filter(r => r.method !== 'initialize')
  }
  expect(await complete('自编译')).toMatchObject([
    { method: 'thread/start', params: { modelProvider: 'alpha', model: 'custom-choice' } },
    { method: 'turn/start', params: { model: 'custom-choice' } },
  ])
  const config = join(root, 'config.toml')
  writeFileSync(config, 'model = "untouched"')
  const draft = store.chats.createConversation()
  const local = store.chats.createConversation()
  await save({ codexKernel: 'installed' })
  expect(original).toMatchObject({ codexKernel: 'custom', threadId: 'thread-A' })
  expect(draft.codexKernel).toBe('installed')
  expect(store.snapshot()).toMatchObject({ runtimeStatus: 'idle', activeProviderId: '', selectedModel: '', modelCatalog: [] })
  store.chats.selectModel('must-not-override')
  expect(local.environment.model).not.toBe('must-not-override')
  const first = await complete('本机')
  expect(store.snapshot().installedThreadModel).toBe('reported-model')
  expect(JSON.stringify(local)).not.toContain('reported-model')
  expect(RuntimeSupervisor.prototype.start).toHaveBeenLastCalledWith({ installed: true, codexBinary: 'local.exe' })
  await save({ codexKernel: 'custom', reloadRuntime: true })
  expect(local).toMatchObject({ codexKernel: 'installed', threadId: 'thread-A' })
  expect(store.snapshot().selectedModel).toBe('')
  const second = await complete('本机继续')
  expect([...first, ...second].map(r => r.method)).toEqual(['thread/start', 'turn/start', 'thread/resume', 'turn/start'])
  for (const { params } of [...first, ...second]) {
    expect(params).not.toHaveProperty('model')
    expect(params).not.toHaveProperty('modelProvider')
    expect(params.approvalPolicy).toBe('on-request')
  }
  expect(first[0].params).toMatchObject({ sandbox: 'workspace-write', config: { web_search: 'disabled' } })
  expect(readFileSync(config, 'utf8')).toBe('model = "untouched"')
  store.chats.selectConversation(original.id)
  expect(store.snapshot().installedThreadModel).toBe('')
  expect((await complete('自编译继续'))[0]).toMatchObject({ method: 'thread/resume', params: { model: 'custom-choice' } })
  expect(RuntimeSupervisor.prototype.start).toHaveBeenCalledTimes(2)
  await save({ codexKernel: 'installed' })
  const next = new AppStore({ storeRoot: root })
  next.load()
  expect(next.snapshot()).toMatchObject({ codexKernel: 'installed', selectedModel: 'custom-choice' })
  next.chats.selectConversation(local.id)
  expect(next.chats.active()?.codexKernel).toBe('installed')
  expect(next.chats.createConversation()).toMatchObject({ codexKernel: 'installed', environment: { providerId: '', model: '' } })
})

it('does not switch during execution or fall back when local Codex is missing', async () => {
  const { store, handlers } = setup()
  const detect = vi.spyOn(installed, 'installedCodex').mockRejectedValueOnce(Error('未找到本机 Codex')).mockResolvedValue('local.exe')
  const save = handlers.get(IpcChannels.settingsSave)!
  await expect(save({ codexKernel: 'installed' })).rejects.toThrow('未找到本机 Codex')
  await expect(save({ codexKernel: 'unknown' })).rejects.toThrow('无效的 Codex 内核')
  expect(store.settings.codexKernel).toBe('custom')
  const running = store.chats.sendUserMessage('进行中')
  await expect(save({ codexKernel: 'installed' })).rejects.toThrow('请等待')
  expect(store.chats.active()?.codexKernel).toBe('custom')
  await store.runtime.stop(store.snapshot().runTarget!)
  await running
  store.settings.load({})
  await save({ codexKernel: 'installed', reloadRuntime: true })
  expect(store.snapshot()).toMatchObject({ runtimeStatus: 'ready', llmProviders: [] })
  await save({ codexKernel: 'custom' })
  expect(store.snapshot().runtimeStatus).toBe('idle')
  await save({ codexKernel: 'installed' })
  detect.mockRejectedValueOnce(Error('已卸载'))
  await expect(store.chats.sendUserMessage('测试')).rejects.toThrow('已卸载')
  expect(store.chats.active()?.messages).toEqual([])
  expect(store.runtime.runningId).toBeNull()
})

it('scopes approvals to the active chat, rejects in-flight edits and resets full access on restart', async () => {
  const { store, handlers } = setup()
  const chat = store.chats.active()!
  const set = (approvalMode: string) => handlers.get(IpcChannels.settingsSave)!({ conversationId: chat.id, approvalMode })
  await expect(set('unexpected')).rejects.toThrow('无效的审批模式')
  await set('auto')
  expect(chat.approvalMode).toBe('auto')
  const running = store.chats.sendUserMessage('测试')
  await expect(set('full')).rejects.toThrow('请等待当前对话执行完成')
  await store.runtime.stop(store.snapshot().runTarget!)
  await running
  await set('full')
  const next = store.chats.createConversation()
  expect(next.approvalMode ?? 'ask').toBe('ask')
  await expect(set('ask')).rejects.toThrow('已切换对话')
  expect(chat.approvalMode).toBe('full')
  store.load()
  store.chats.selectConversation(chat.id)
  expect(store.chats.active()?.approvalMode).toBe('ask')
})

it('restores the draft when stopping before the first turn starts', async () => {
  const { store, calls } = setup()
  const running = store.chats.sendUserMessage('保留这条草稿')
  await store.runtime.stop(store.snapshot().runTarget!)
  await running
  expect(store.snapshot().composerDraft).toBe('保留这条草稿')
  expect(store.chats.active()!.messages).toEqual([])
  expect(calls).not.toContain('turn/start')
})

it('serializes sends before initialization and scopes actions to the running conversation', async () => {
  const { store, calls, push, handlers } = setup()
  const a = store.chats.active()!
  const executing = store.chats.sendUserMessage('A')
  const target = store.snapshot().runTarget!
  await expect(store.chats.sendUserMessage('double submit')).rejects.toThrow()
  await vi.waitFor(() => expect(calls).toContain('turn/start'))
  push({
    id: 20,
    method: 'item/commandExecution/requestApproval',
    params: { threadId: 'thread-A', turnId: 'turn-A', command: 'test' },
  })
  const request = store.snapshot().pendingPrompt!.requestId
  const b = store.chats.createConversation()
  expect(store.snapshot()).toMatchObject({ runningId: a.id, turnRunning: false, pendingPrompt: null })
  expect(() => handlers.get(IpcChannels.conversationSteer)!(target, 'B')).toThrow()
  expect(() => handlers.get(IpcChannels.promptAnswer)!(target, request, { decision: 'accept' })).toThrow()
  await expect(store.runtime.stop({ ...target, conversationId: b.id })).rejects.toThrow()
  const queued = store.chats.sendUserMessage('B')
  expect(store.snapshot().runStates[b.id]).toBe('等待工作目录')
  await store.runtime.stop(store.snapshot().runTarget!)
  await queued
  expect(store.snapshot().composerDraft).toBe('B')
  expect(b.messages).toEqual([])
  expect(calls).not.toContain('turn/steer')
  store.chats.selectConversation(a.id)
  handlers.get(IpcChannels.promptAnswer)!(target, request, { decision: 'decline' })
  push({
    method: 'turn/completed',
    params: { threadId: 'thread-A', turn: { id: 'turn-A', status: 'completed' } },
  })
  await executing
  expect(store.runtime.runningId).toBeNull()
  await expect(store.runtime.stop(target)).rejects.toThrow()
})

it('migrates legacy data, protects established cwd, keeps model and file local, and clears stale threads', async () => {
  const { store, root, handlers } = setup()
  const path = join(root, 'desktop-state-v3.json')
  writeFileSync(
    path,
    JSON.stringify({
      workDirectory: root,
      conversations: [
        {
          id: 'A',
          title: 'old',
          threadId: 'stale',
          messages: [{ text: 'A' }],
          cwd: root,
          expertRole: '保留',
        },
      ],
    }),
  )
  store.load()
  const a = store.chats.active()!
  expect(a.threadId).toBeNull()
  expect(a.codexKernel).toBe('custom')
  store.chats.selectModel('my-model')
  writeFileSync(join(root, 'a.txt'), 'A')
  store.workspace.openWorkspaceFile(store.chats.active()!, 'a.txt')
  handlers.get(IpcChannels.settingsSave)!({ workDirectory: tmpdir() })
  expect(a.environment).toMatchObject({ cwd: root, model: 'my-model', expertRole: '保留' })
  const b = store.chats.createConversation()
  expect(b.environment.cwd).toBe(tmpdir())
  expect(b.environment.model).not.toBe('my-model')
  expect(store.snapshot().openDocumentText).toBe('')
  store.chats.selectConversation(a.id)
  expect(store.snapshot().openDocumentText).toBe('A')
  expect(JSON.parse(readFileSync(path, 'utf8')).conversations[1].environment.cwd).toBe(root)
})

it('releases the owner and invalidates thread pointers after process loss', async () => {
  const { store, rpc, calls } = setup()
  expect(JSON.stringify(store.snapshot())).not.toContain('test-secret')
  const result = store.chats.sendUserMessage('test')
  await vi.waitFor(() => expect(calls).toContain('turn/start'))
  rpc.close()
  await result
  expect(store.snapshot()).toMatchObject({ runtimeStatus: 'failed', runningId: null })
  expect(store.chats.active()!.unreadRunId).toBeUndefined()
  expect(store.chats.active()!.threadId).toBeNull()
  expect(store.chats.active()!.messages.at(-1)).toMatchObject({ kind: 'status' })
})

it('limits project context to the current member and assigned task', () => {
  const work = {
    me: 'me',
    projects: [
      {
        id: 'p',
        title: '项目',
        members: ['me'],
        skills: ['s'],
        connectors: ['c'],
        tasks: [
          { id: 't', title: '我的任务', status: 'todo', assignee: 'me', plan: 'plan', criteria: '字段完整' },
          { id: 'limited', title: '限制连接器', status: 'todo', assignee: 'me', connectors: ['unavailable'] },
          { id: 'c', title: '已撤销', status: 'cancelled', assignee: 'me' },
          { id: 'other', title: '其他任务', status: 'todo', assignee: 'someone' },
        ],
        plans: [{ id: 'plan', title: '交付计划', stage: 'doing' as const }],
      },
    ],
  }
  expect(resolveProject(work, 'me', 'p', 't').context).toMatchObject({
    projectId: 'p',
    taskId: 't',
    skillIds: ['s'],
    connectorIds: ['c'],
  })
  expect(resolveProject(work, 'me', 'p', 'limited').context.connectorIds).toEqual([])
  expect(JSON.parse(resolveProject(work, 'me', 'p', 't').description)).toMatchObject({ plan: '交付计划', criteria: '字段完整' })
  expect(() => resolveProject(work, 'me', 'p', 'c')).toThrow('任务已取消')
  expect(() => resolveProject(work, 'me', 'p', 'other')).toThrow()
  expect(() => resolveProject(work, 'wrong', 'p')).toThrow()
  expect(() => resolveProject({ ...work, projects: [] }, 'me', 'p')).toThrow()
})

it('rechecks project membership before starting Codex and keeps project directories separate', async () => {
  const { store, root, calls } = setup()
  const me = 'employee'
  const network = vi.spyOn(globalThis, 'fetch')
  network.mockResolvedValueOnce(Response.json({ me, workspaceId: 1, token: 'test' }))
  network.mockResolvedValueOnce(
    Response.json({
      account: { name: me },
      me,
      projects: [
        {
          id: 'p',
          title: 'Project',
          members: [me],
          tasks: [{ id: 't', title: 'Task', assignee: me }],
          connectors: ['mcp'],
        },
      ],
    }),
  )
  await store.requestWork({ op: 'login' })
  const task = store.chats.createConversation('p', 't')
  expect(task.environment.cwd).not.toBe(root)
  expect(store.chats.createConversation('p').environment.cwd).toBe(task.environment.cwd)
  store.chats.selectConversation(task.id)
  store.workspace.selectGroup(store.chats.active()!, root)
  expect(store.chats.createConversation('p').environment.cwd).toBe(root)
  store.chats.selectConversation(task.id)
  network.mockResolvedValueOnce(Response.json({ me, projects: [] }))
  await expect(store.chats.sendUserMessage('private')).rejects.toThrow('项目')
  expect(calls).toEqual([])
  expect(task.messages).toEqual([])
  expect(store.runtime.runningId).toBeNull()
})

it('isolates managed project folders and skips missing manual folders', () => {
  const { store, root } = setup()
  const projects = ['a', 'b'].map((id) => ({ id, title: '同名项目', members: ['me', 'other'] }))
  store.projects.work = { me: 'me', projects }
  const first = store.chats.createConversation('a')
  const path = first.environment.cwd
  expect(path.startsWith(join(root, 'project-workspaces'))).toBe(true)
  expect(store.chats.createConversation('b').environment.cwd).not.toBe(path)
  expect(store.snapshot().groups.some((g) => g.path === path)).toBe(false)
  store.projects.work.me = 'other'
  expect(store.chats.createConversation('a').environment.cwd).not.toBe(path)
  store.projects.work.me = 'me'
  first.environment.cwd = join(root, 'missing')
  expect(store.chats.createConversation('a').environment.cwd).toBe(path)
  store.chats.selectConversation(first.id)
  expect(first.environment.cwd).toBe(path)
  expect(store.chats.createConversation().environment.cwd).toBe(root)
})

function localSetup() {
  const env = setup()
  const { store, handlers } = env
  store.projects.work = {
    me: 'me', agents: [{ id: 'agent', role: '研发' }],
    projects: ['a', 'b'].map(id => ({
      id, title: '同名', members: ['me', 'other'], experts: [{ id: 'agent' }],
      tasks: [{ id: 't', assignee: 'me', title: '任务', status: 'todo', experts: [] }],
    })),
  }
  const local = (action?: LocalAction, id = 'a') =>
    handlers.get(IpcChannels.localWorkspace)!(id, action) as WorkspaceDetails
  return { ...env, local }
}

it('uses current project grants for an old chat, including when choosing and sending with an expert', async () => {
  const { store, handlers, calls, push } = localSetup()
  const work = store.projects.work
  const project = work.projects![0]
  project.experts = []
  const chat = store.chats.createConversation('a')
  chat.messages.push(createTimelineItem({ id: 'old', kind: 'userText', text: '之前的消息' }))
  const view = () => store.snapshot().conversations.find(c => c.id === chat.id)!.environment
  const select = () => handlers.get(IpcChannels.settingsSave)!({ conversationId: chat.id, chatEdit: { expert: 'agent' } })
  await expect(select()).rejects.toThrow('专家未授权')
  project.experts = [{ id: 'agent' }]
  project.skills = ['report']
  project.connectors = ['docs']
  expect(view().project).toMatchObject({ expertIds: ['agent'], skillIds: ['report'], connectorIds: ['docs'] })
  await select()
  expect(view().expertRole).toBe('研发')
  vi.spyOn(store.projects, 'currentWork').mockResolvedValue(work)
  project.skills = ['review']
  const running = store.chats.sendUserMessage('继续之前的工作')
  await vi.waitFor(() => expect(calls).toContain('turn/start'))
  push({ method: 'turn/completed', params: { threadId: 'thread-A', turn: { id: 'turn-A', status: 'completed' } } })
  await running
  expect(chat.messages.map(m => m.text)).toEqual(['之前的消息', '继续之前的工作'])
  expect(chat.environment.project?.skillIds).toEqual(['review'])
  project.experts = []
  expect(view().expertRole).toBeUndefined()
  await expect(select()).rejects.toThrow('专家未授权')
  await expect(store.chats.sendUserMessage('越权')).rejects.toThrow('专家未授权')
  expect(calls.filter(method => method === 'turn/start')).toHaveLength(1)
})

it('respects task overrides, reassignment and offline state even when history lists an expert', async () => {
  const { store, handlers } = localSetup()
  const work = store.projects.work
  const task = work.projects![0].tasks![0]
  const chat = store.chats.createConversation('a', 't')
  chat.environment.project!.expertIds = ['agent']
  const ids = () => store.snapshot().conversations.find(c => c.id === chat.id)!.environment.project!.expertIds
  expect(ids()).toEqual([])
  await expect(handlers.get(IpcChannels.settingsSave)!({
    conversationId: chat.id, chatEdit: { expert: 'agent' },
  })).rejects.toThrow('专家未授权')
  delete task.experts
  expect(ids()).toEqual(['agent'])
  task.assignee = 'other'
  expect(ids()).toEqual([])
  task.assignee = 'me'
  work.error = '离线'
  expect(ids()).toEqual([])
})

it('keeps bindings local to the account and project, including across renames and restarts', () => {
  const { store, root, local } = localSetup()
  const history = store.chats.createConversation('a')
  const original = history.environment.cwd
  const work = join(root, '源码')
  const paths = { root: join(root, '本地'), work, documents: join(root, '资料') }
  expect(() => local({ op: 'configure', paths: { work: '../bad' } })).toThrow('绝对目录')
  const saved = local({ op: 'configure', paths })
  expect(saved.paths.cache).toBe(join(paths.root, '.ai', 'cache'))
  expect(local(undefined, 'b').configured).toBe(false)
  expect(store.chats.createConversation('a', 't').environment.cwd).toBe(work)
  expect(history.environment.cwd).toBe(original)
  expect(store.chats.createConversation().environment.cwd).toBe(root)
  expect(store.snapshot().groups.some(g => g.path === work)).toBe(false)
  store.projects.work.me = 'other'
  expect(local().configured).toBe(false)
  store.projects.work.me = 'me'
  store.projects.work.projects![0].title = '改名'
  const restarted = new AppStore({ storeRoot: root })
  restarted.load()
  restarted.projects.work = store.projects.work
  expect(restarted.chats.createConversation('a').environment.cwd).toBe(work)
  local({ op: 'reset' })
  expect(store.chats.createConversation('a').environment.cwd).toBe(original)
  expect(() => local(undefined, 'missing')).toThrow('项目')
})

it('saves a personal directory independently of the current project and rejects invalid folders', async () => {
  const { store, root, local, handlers } = localSetup()
  const { paths } = local({ op: 'configure', paths: { root: join(root, 'project') } })
  const active = store.chats.createConversation('a')
  const personal = join(root, 'personal')
  mkdirSync(personal)
  const save = handlers.get(IpcChannels.settingsSave)!
  await save({ workDirectory: personal })
  await expect(save({ workDirectory: join(root, 'missing') })).rejects.toThrow('找不到个人工作目录')
  expect(active.environment.cwd).toBe(paths.work)
  expect(store.chats.createConversation().environment.cwd).toBe(personal)
  expect(store.chats.createConversation('a', 't').environment.cwd).toBe(paths.work)
})

it('lets a member detach missing memory and refuses changes during project execution', async () => {
  const { root, local, store, calls, push } = localSetup()
  const paths = { root: join(root, 'local') }
  const config = local({ op: 'configure', paths })
  local({ op: 'save', kind: 'memory', name: '旧决策', content: '关闭测试', enabled: true })
  const chat = store.chats.createConversation('a')
  rmSync(join(config.paths.ai, 'memory', '旧决策.md'))
  expect(local().missing).toEqual(['旧决策'])
  expect(() => store.workspace.local.context(chat, '看看')).toThrow('已移走')
  local({ op: 'configure', paths })
  expect(store.workspace.local.context(chat, '看看')?.resources).toEqual([])
  vi.spyOn(store.projects, 'currentWork').mockResolvedValue(store.projects.work)
  const running = store.chats.sendUserMessage('开始')
  await vi.waitFor(() => expect(calls).toContain('turn/start'))
  expect(store.runtime.busy(config.paths.outputs)).toBe(true)
  expect(store.runtime.busy(config.paths.documents)).toBe(false)
  expect(() => local({ op: 'reset' })).toThrow('请等待')
  push({ method: 'turn/completed', params: { threadId: 'thread-A', turn: { id: 'turn-A', status: 'completed' } } })
  await running
  expect(local({ op: 'reset' }).configured).toBe(false)
})

it('scopes file previews, task outputs and defaults to the authorized project', async () => {
  const { store, root, local } = localSetup()
  const { paths } = local({ op: 'configure', paths: { root: join(root, 'app') } })
  expect(() => local({ op: 'default', cloudExpert: 'unknown' })).toThrow('未授权')
  local({ op: 'default', cloudExpert: 'agent' })
  expect(store.chats.createConversation('a', 't').environment.expertEmployeeId).toBeUndefined()
  const chat = store.chats.createConversation('a')
  expect(chat.environment.expertEmployeeId).toBe('agent')
  const result = join(paths.outputs, 'report.md')
  writeFileSync(result, '报告')
  chat.messages.push(createTimelineItem({ id: 'm', kind: 'fileChange', text: '', paths: [result] }))
  expect((await store.workspace.outputs([chat]))[0].path).toBe(result)
  for (const dir of [paths.documents, paths.templates, paths.outputs]) {
    const file = join(dir, '文档.md')
    writeFileSync(file, '本地')
    expect(store.workspace.readWorkspaceFile(chat, file)).toBe('本地')
    expect(() => store.workspace.readWorkspaceFile(store.chats.createConversation('b'), file)).toThrow('超出')
  }
  expect(() => store.workspace.listFiles(chat, paths.ai)).toThrow('超出')
  expect(() => store.workspace.listFiles(chat, '../documents')).toThrow('超出')
})

it('loads only reviewed local text, rechecks edits, and never promotes local experts to cloud grants', () => {
  const { store, root, local } = localSetup()
  const { paths } = local({ op: 'configure', paths: { root: join(root, 'app') } })
  for (const kind of ['experts', 'rules', 'memory', 'skills'] as const)
    local({ op: 'save', kind, name: '本地', content: '标记-' + kind, enabled: true })
  local({ op: 'default', expert: '本地' })
  const chat = store.chats.createConversation('a')
  const context = (s = '') => store.workspace.local.context(chat, s)!.resources
  expect(chat.environment.localExpert).toBe('本地')
  expect(chat.environment.expertEmployeeId).toBeUndefined()
  expect(JSON.stringify(store.snapshot())).not.toContain('标记-')
  expect(context()).toHaveLength(3)
  expect(context('/本地技能「本地」')).toHaveLength(4)
  expect(() => context('/本地技能「其他」')).toThrow('不可用')
  expect(() => local({ op: 'save', kind: 'rules', name: '../外部', content: '内容', enabled: true })).toThrow('名称')
  const old = local().items.find(i => i.kind === 'rules')!
  const file = join(paths.ai, 'rules', '本地.md')
  writeFileSync(file, '外部修改')
  expect(() => context()).toThrow('重新确认')
  expect(() => local({ op: 'save', ...old })).toThrow('变更')
  const updated = local().items.find(i => i.kind === 'rules')!
  expect(updated.enabled).toBe(false)
  local({ op: 'save', ...updated })
  expect(context()).toHaveLength(2)
  local({ op: 'delete', ...updated })
  expect(local().items).toHaveLength(3)
  local({ op: 'reset' })
  expect(chat.environment.localExpert).toBeUndefined()
  expect(readFileSync(join(paths.ai, 'skills', '本地', 'SKILL.md'), 'utf8')).toBe('标记-skills')
})

it('hides a missing saved group without discarding it or redirecting existing work', async () => {
  const { store, root, calls } = setup()
  const path = join(root, 'offline')
  const group = { name: '已离线', path }
  store.workspace.load({ workDirectory: root, groups: [group] })
  store.projects.work = { me: 'me', projects: [{ id: 'p', title: '项目', owner: 'me' }] }
  const chat = store.chats.createConversation('p')
  expect(store.snapshot().groups).not.toContainEqual(group)
  expect(store.workspace.groups).toContainEqual(group)
  mkdirSync(path)
  store.workspace.selectGroup(chat, path)
  expect(store.snapshot().groups).toContainEqual(group)
  chat.messages.push(createTimelineItem({ id: 'm', kind: 'userText', text: '历史消息' }))
  rmdirSync(path)
  await expect(store.chats.sendUserMessage('继续')).rejects.toThrow('原项目目录不可用')
  expect(chat.environment.cwd).toBe(path)
  expect(calls).toEqual([])
})

it('orders explicit follow-ups, removes by ID and rejects stale queue controls', async () => {
  const { store, handlers, calls, push } = setup()
  const running = store.chats.sendUserMessage('start')
  const first = store.snapshot().runTarget!
  const change = handlers.get(IpcChannels.conversationQueue)!
  for (const text of ['A', 'B', 'C']) change(first, { kind: 'add', text })
  const [, b, c] = store.snapshot().queuedMessages
  change(first, { kind: 'move', id: c.id, to: 0 })
  change(first, { kind: 'remove', id: b.id })
  expect(store.snapshot().queuedMessages.map(m => m.text)).toEqual(['C', 'A'])
  expect(() => change(first, { kind: 'remove', id: b.id })).toThrow()
  expect(() => change(first, { kind: 'add', text: '  ' })).toThrow()
  expect(calls).not.toContain('turn/steer')
  for (let i = 1; i <= 3; i++) {
    await vi.waitFor(() => expect(calls.filter(c => c === 'turn/start')).toHaveLength(i))
    expect(store.chats.active()!.unreadRunId).toBeUndefined()
    if (i === 2) expect(() => change(first, { kind: 'remove', id: c.id })).toThrow('回合已变更')
    push({ method: 'turn/completed', params: { threadId: 'thread-A', turn: { id: 'turn-A', status: 'completed' } } })
  }
  await running
  expect(store.snapshot().queuedMessages).toEqual([])
  expect(store.chats.active()!.messages.map(m => m.text)).toEqual(['start', 'C', 'A'])
  expect(store.chats.active()!.unreadRunId).toBeTruthy()
})

it('restores only unsent follow-ups to their own conversation on interruption', async () => {
  const { store, calls, push } = setup()
  const result = store.chats.sendUserMessage('sent')
  const target = store.snapshot().runTarget!
  await vi.waitFor(() => expect(calls).toContain('turn/start'))
  for (const text of ['next', 'last']) store.runtime.changeQueue(target, { kind: 'add', text })
  store.chats.createConversation()
  expect(store.snapshot().queuedMessages).toEqual([])
  await store.runtime.stop(target)
  push({ method: 'turn/completed', params: { threadId: 'thread-A', turn: { id: 'turn-A', status: 'interrupted' } } })
  await result
  expect(store.snapshot().composerDraft).toBe('')
  store.chats.selectConversation(target.conversationId)
  expect(store.snapshot().composerDraft).toBe('next\nlast')
  expect(store.chats.active()!.unreadRunId).toBeUndefined()
  expect(store.snapshot().queuedMessages).toEqual([])
})

it('rejects a delayed stop after a queued message becomes the next turn', async () => {
  const { store, calls, push } = setup()
  const result = store.chats.sendUserMessage('first')
  const first = store.snapshot().runTarget!
  await store.runtime.steer(first, store.chats.active()!, 'queued')
  const complete = () =>
    push({
      method: 'turn/completed',
      params: { threadId: 'thread-A', turn: { id: 'turn-A', status: 'completed' } },
    })
  await vi.waitFor(() => expect(calls).toContain('turn/start'))
  complete()
  await vi.waitFor(() => expect(calls.filter((c) => c === 'turn/start')).toHaveLength(2))
  await expect(store.runtime.stop(first)).rejects.toThrow('回合已变更')
  expect(calls).not.toContain('turn/interrupt')
  complete()
  await result
  expect(store.chats.active()!.messages.map((m) => m.text)).toEqual(['first', 'queued'])
})

it('rejects a stale file request when another conversation has the same relative path', () => {
  const { root, store, handlers } = setup()
  const a = store.chats.active()!
  const b = store.chats.createConversation()
  writeFileSync(join(root, 'note.txt'), 'original')
  const save = handlers.get(IpcChannels.fileSave)!
  expect(() => save(a.id, 'note.txt', 'late')).toThrow()
  expect(() => handlers.get(IpcChannels.fileRead)!(a.id, 'note.txt')).toThrow()
  expect(() => handlers.get(IpcChannels.fileOpen)!(a.id, 'note.txt')).toThrow()
  expect(readFileSync(join(root, 'note.txt'), 'utf8')).toBe('original')
  expect(() => save(b.id, 'note.txt', 'unreviewed')).toThrow()
  handlers.get(IpcChannels.fileOpen)!(b.id, 'note.txt')
  expect(save(b.id, 'note.txt', 'updated')).toBe(true)
  expect(handlers.get(IpcChannels.fileRead)!(b.id, 'note.txt')).toBe('updated')
})

it('does not overwrite an externally changed file or a different active document', () => {
  const { store, handlers, root } = setup()
  const file = join(root, 'sample.txt')
  writeFileSync(file, 'initial')
  store.workspace.openWorkspaceFile(store.chats.active()!, file)
  const save = () => handlers.get(IpcChannels.fileSave)!(store.chats.active()!.id, file, 'my changes')
  writeFileSync(file, 'external')
  expect(save).toThrow('修改')
  expect(store.workspace.readWorkspaceFile(store.chats.active()!, file)).toBe('external')
  store.workspace.openWorkspaceFile(store.chats.active()!, file)
  expect(save()).toBe(true)
  expect(store.workspace.readWorkspaceFile(store.chats.active()!, file)).toBe('my changes')
})

it('narrows project skills by task and rejects an archived project', () => {
  const project = {
    id: 'p',
    title: 'P',
    goal: 'G',
    members: ['u'],
    phase: 'draft',
    experts: [{ id: 'dev' }],
    connectors: ['read'],
    skills: ['write', 'review'],
    tasks: [
      {
        id: 't',
        title: 'test',
        status: 'todo',
        assignee: 'u',
        criteria: 'C',
        skills: ['review'],
        experts: [],
        connectors: [],
      },
    ],
  }
  const resolve = () => resolveProject({ me: 'u', projects: [project] }, 'u', 'p', 't')
  expect(resolve().context).toMatchObject({
    skillIds: ['review'],
    expertIds: [],
    connectorIds: [],
  })
  project.phase = 'archived'
  expect(resolve).toThrow('归档')
})
