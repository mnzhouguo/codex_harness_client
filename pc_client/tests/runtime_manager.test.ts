import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { JsonRpcClient } from '../src/core/json_rpc_client'
import { AppStore } from '../src/main/app_store'
import { registerHandlers, type Handler } from '../src/main/handlers'
import { RuntimeSupervisor } from '../src/main/runtime_supervisor'
import { IpcChannels } from '../src/shared/ipc'
import { resolveProject } from '../src/main/conversation_environment'

const roots: string[] = []
afterEach(() => {
  vi.restoreAllMocks()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'chat-test-'))
  roots.push(root)
  const store = new AppStore({ storeRoot: root })
  store.load()
  store.codexBinaryPath = 'fake'
  store.codexHomePath = root
  store.setWorkDirectory(root)
  store.llmProviders[0].apiKey = 'test-secret'
  const handlers = new Map<string, Handler>()
  registerHandlers(store, (key, fn) => handlers.set(key, fn))
  const calls: string[] = []
  const push = (msg: unknown) => rpc.push(JSON.stringify(msg) + '\n')
  const rpc = new JsonRpcClient((line) => {
    const { method, id } = JSON.parse(line)
    calls.push(method)
    if (!method || !id) return
    push({ id, result: { thread: { id: 'thread-A' }, turn: { id: 'turn-A' } } })
  })
  vi.spyOn(RuntimeSupervisor.prototype, 'start').mockResolvedValue(rpc)
  return { root, store, handlers, calls, push, rpc }
}

it('serializes sends before initialization and scopes actions to the running conversation', async () => {
  const { store, calls, push, handlers } = setup()
  const a = store.active()!
  const executing = store.sendUserMessage('A')
  const target = store.snapshot().runTarget!
  await expect(store.sendUserMessage('double submit')).rejects.toThrow()
  await vi.waitFor(() => expect(calls).toContain('turn/start'))
  push({
    id: 20,
    method: 'item/commandExecution/requestApproval',
    params: { threadId: 'thread-A', turnId: 'turn-A', command: 'test' },
  })
  const request = store.snapshot().pendingPrompt!.requestId
  const b = store.createConversation()
  expect(store.snapshot()).toMatchObject({ runningId: a.id, turnRunning: false, pendingPrompt: null })
  expect(() => handlers.get(IpcChannels.conversationSteer)!(target, 'B')).toThrow()
  expect(() => handlers.get(IpcChannels.promptAnswer)!(target, request, { decision: 'accept' })).toThrow()
  await expect(store.runtime.stop({ ...target, conversationId: b.id })).rejects.toThrow()
  const queued = store.sendUserMessage('B')
  expect(store.snapshot().runStates[b.id]).toBe('等待工作目录')
  await store.runtime.stop(store.snapshot().runTarget!)
  await queued
  expect(store.snapshot().composerDraft).toBe('B')
  expect(b.messages).toEqual([])
  expect(calls).not.toContain('turn/steer')
  store.selectConversation(a.id)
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
  const path = join(root, 'mvp_chat_state_v2.json')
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
  const a = store.active()!
  expect(a.threadId).toBeNull()
  store.selectModel('my-model')
  writeFileSync(join(root, 'a.txt'), 'A')
  store.openWorkspaceFile('a.txt')
  handlers.get(IpcChannels.settingsSave)!({ workDirectory: tmpdir() })
  expect(a.environment).toMatchObject({ cwd: root, model: 'my-model', expertRole: '保留' })
  const b = store.createConversation()
  expect(b.environment.cwd).toBe(tmpdir())
  expect(b.environment.model).not.toBe('my-model')
  expect(store.snapshot().openDocumentText).toBe('')
  store.selectConversation(a.id)
  expect(store.snapshot().openDocumentText).toBe('A')
  expect(JSON.parse(readFileSync(path, 'utf8')).conversations[1].environment.cwd).toBe(root)
})

it('releases the owner and invalidates thread pointers after process loss', async () => {
  const { store, rpc, calls } = setup()
  expect(JSON.stringify(store.snapshot())).not.toContain('test-secret')
  const result = store.sendUserMessage('test')
  await vi.waitFor(() => expect(calls).toContain('turn/start'))
  rpc.close()
  await result
  expect(store.snapshot()).toMatchObject({ runtimeStatus: 'failed', runningId: null })
  expect(store.active()!.threadId).toBeNull()
  expect(store.active()!.messages.at(-1)).toMatchObject({ kind: 'status' })
})

it('limits project context to the current member and assigned task', () => {
  const work = {
    me: 'me',
    projects: [
      {
        id: 'p',
        members: ['me'],
        skills: ['s'],
        connectors: ['c'],
        tasks: [
          { id: 't', assignee: 'me' },
          { id: 'other', assignee: 'someone' },
        ],
      },
    ],
  }
  expect(resolveProject(work, 'me', 'p', 't').context).toMatchObject({
    projectId: 'p',
    taskId: 't',
    skillIds: ['s'],
    connectorIds: ['c'],
  })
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
  const task = store.createConversation('p', 't')
  expect(task.environment.cwd).toBe('')
  store.selectGroup(root)
  expect(store.createConversation('p').environment.cwd).toBe(root)
  store.selectConversation(task.id)
  network.mockResolvedValueOnce(Response.json({ me, projects: [] }))
  await expect(store.sendUserMessage('private')).rejects.toThrow('项目')
  expect(calls).toEqual([])
  expect(task.messages).toEqual([])
  expect(store.runtime.runningId).toBeNull()
})

it('rejects a delayed stop after a queued message becomes the next turn', async () => {
  const { store, calls, push } = setup()
  const result = store.sendUserMessage('first')
  const first = store.snapshot().runTarget!
  await store.runtime.steer(first, store.active()!, 'queued')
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
  expect(store.active()!.messages.map((m) => m.text)).toEqual(['first', 'queued'])
})

it('rejects a stale file request when another conversation has the same relative path', () => {
  const { root, store, handlers } = setup()
  const a = store.active()!
  const b = store.createConversation()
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
  store.openWorkspaceFile(file)
  const save = () => handlers.get(IpcChannels.fileSave)!(store.active()!.id, file, 'my changes')
  writeFileSync(file, 'external')
  expect(save).toThrow('修改')
  expect(store.readWorkspaceFile(file)).toBe('external')
  store.openWorkspaceFile(file)
  expect(save()).toBe(true)
  expect(store.readWorkspaceFile(file)).toBe('my changes')
})

it('narrows project skills by task and rejects a withdrawn release', () => {
  const project = {
    id: 'p',
    title: 'P',
    goal: 'G',
    members: ['u'],
    capabilityVersion: 1,
    experts: [{ id: 'dev' }],
    connectors: ['project-query'],
    skills: ['arkui-adapt', 'device-review'],
    tasks: [
      {
        id: 't',
        title: 'test',
        assignee: 'u',
        criteria: 'C',
        skills: ['device-review'],
        experts: [],
        connectors: [],
      },
    ],
  }
  const resolve = () => resolveProject({ me: 'u', projects: [project] }, 'u', 'p', 't')
  expect(resolve().context).toMatchObject({
    skillIds: ['device-review'],
    expertIds: [],
    connectorIds: [],
    capabilityVersion: 1,
  })
  project.capabilityVersion = 2
  expect(resolve).toThrow('版本')
})
