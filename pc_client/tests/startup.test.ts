import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { config } from '../src/core/client_config'
import { AppStore } from '../src/main/app_store'
import { createTimelineItem } from '../src/shared/models/message'
import { startTestTeam } from './live/support/team'

const safeStorage = {
  encryptString: (value: string) => Buffer.from(value),
  decryptString: (value: Buffer) => value.toString(),
}

it('preserves unreadable state when closing the startup error window', async () => {
  const root = mkdtempSync(join(tmpdir(), 'startup-'))
  const file = join(root, 'mvp_chat_state_v2.json')
  try {
    writeFileSync(file, '{"conversations":[')
    const store = new AppStore({ storeRoot: root })
    expect(() => store.load()).toThrow()
    await store.dispose()
    expect(readFileSync(file, 'utf8')).toBe('{"conversations":[')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

it('creates an ordinary project and restores its messages without old execution permissions', async () => {
  const root = mkdtempSync(join(tmpdir(), 'project-'))
  const team = await startTestTeam()
  const previous = config.team.baseUrl
  config.team.baseUrl = team.base
  const options = { storeRoot: root, safeStorage }
  let store = new AppStore(options)
  try {
    const file = join(root, 'mvp_chat_state_v2.json')
    writeFileSync(file, JSON.stringify({ cloudBaseUrl: 'https://ignored.example', workDirectory: root }))
    store.load()
    await store.requestWork({ op: 'login', name: 'tester', password: 'local-test' })
    await expect(store.requestWork({ op: 'create', title: ' ', goal: '目标' })).rejects.toThrow('名称')
    await expect(store.requestWork({ op: 'unknown' })).rejects.toThrow('不支持')
    await store.requestWork({ op: 'create', title: ' 周报 ', goal: ' 汇总进展 ', extra: true })
    const project = store.snapshot().work.projects![0]
    expect(project).toMatchObject({ title: '周报', goal: '汇总进展', phase: 'draft' })
    const chat = store.chats.createConversation(project.id)
    expect(statSync(chat.environment.cwd).isDirectory()).toBe(true)
    expect(chat.environment.cwd).not.toBe(root)
    expect(store.snapshot().groups).toContainEqual({ name: '周报', path: chat.environment.cwd })
    const assigned = chat.environment.cwd
    chat.environment.cwd = ''
    store.persist()
    await store.dispose()
    store = new AppStore(options)
    store.load()
    const repaired = store.chats.requireActive(chat.id)
    expect(repaired.environment.cwd).toBe(assigned)
    expect(store.workspace.workDirectory).toBe(root)
    repaired.messages.push(createTimelineItem({ id: 'm', kind: 'userText', text: '项目进度' }))
    repaired.threadId = 'old-thread'
    Object.assign(repaired.environment, {
      cwd: root,
      expertEmployeeId: 'revoked',
      expertRole: 'obsolete',
      expertSystemPrompt: 'obsolete',
      expertSkillRoots: ['obsolete'],
    })
    Object.assign(repaired.environment.project!, { localConfig: 'obsolete' })
    store.persist()
    await store.dispose()
    store = new AppStore(options)
    store.load()
    await store.projects.refresh()
    const restored = store.chats.requireActive(chat.id)
    expect(restored).toMatchObject({
      threadId: null,
      messages: [{ text: '项目进度' }],
      environment: { cwd: root, expertSkillRoots: [], project: { projectId: project.id } },
    })
    expect(restored.environment.expertEmployeeId).toBeUndefined()
    expect(JSON.stringify(restored)).not.toContain('obsolete')
  } finally {
    await store.dispose()
    config.team.baseUrl = previous
    team.close()
    rmSync(root, { recursive: true, force: true })
  }
})

it('requires a verified employee session and allows re-login after expiry', async () => {
  const root = mkdtempSync(join(tmpdir(), 'login-'))
  const network = vi.spyOn(globalThis, 'fetch')
  try {
    const restart = () => {
      const app = new AppStore({ storeRoot: root, safeStorage })
      app.load()
      return app
    }
    let store = restart()
    expect(store.snapshot().work.account).toBeUndefined()
    await store.projects.refresh()
    await expect(store.requestWork({ op:'asset_read', project:'p' })).rejects.toThrow('登录')
    expect(network).not.toHaveBeenCalled()
    const login = () => {
      network.mockResolvedValueOnce(Response.json({ token: 'test-token', me: 'employee', workspaceId: 7 }))
      network.mockResolvedValueOnce(Response.json({ me: 'employee', account: { name: 'test' }, projects: [] }))
      return store.requestWork({ op: 'login', name: 'test', password: 'fixture' })
    }
    network.mockResolvedValueOnce(Response.json({ error: '账号或密码错误' }, { status: 400 }))
    await expect(store.requestWork({ op: 'login' })).rejects.toThrow('账号或密码错误')
    expect(store.snapshot().work.account).toBeUndefined()
    await login()
    expect(store.settings.cloudWorkspaceId).toBe(7)
    await expect(store.requestWork({ op:'asset_read', project:'p' })).rejects.toThrow('项目不存在')
    expect(network.mock.calls[1][1]?.headers).not.toHaveProperty('x-workspace-id')
    expect(network.mock.calls[2][1]?.headers).toHaveProperty('x-workspace-id', '7')
    store = restart()
    network.mockRejectedValueOnce(Error('offline'))
    await store.projects.refresh()
    expect(store.snapshot().work.account).toEqual({ name: 'test' })
    expect(JSON.stringify(store.snapshot())).not.toContain('test-token')
    network.mockResolvedValueOnce(Response.json({ error: '登录已失效' }, { status: 401 }))
    await store.projects.refresh()
    expect(store.snapshot().work.account).toBeUndefined()
    expect(store.snapshot().conversations).toEqual([])
    expect(restart().snapshot().work.account).toBeUndefined()
    await login()
    network.mockResolvedValueOnce(Response.json({ ok: true }))
    await store.requestWork({ op: 'logout' })
    expect(store.snapshot().work.account).toBeUndefined()
    expect(restart().snapshot().work.account).toBeUndefined()
  } finally {
    network.mockRestore()
    rmSync(root, { recursive: true, force: true })
  }
})

it.each(['docx', 'pdf', 'mp4', 'md'])('restores a %s preview without copying binary data into the snapshot', (ext) => {
  const root = mkdtempSync(join(tmpdir(), 'workbench-'))
  try {
    const file = join(root, 'preview.' + ext)
    writeFileSync(file, 'preview contents')
    writeFileSync(join(root, 'mvp_chat_state_v2.json'), JSON.stringify({ workDirectory: root, openFilePath: file }))
    const store = new AppStore({ storeRoot: root })
    store.load()
    expect(store.snapshot()).toMatchObject({
      openDocumentPath: file,
      openDocumentText: ext === 'md' ? 'preview contents' : '',
    })
    expect(store.workspace.readWorkspaceFileBase64(store.chats.active()!, file)).toBe(Buffer.from('preview contents').toString('base64'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
