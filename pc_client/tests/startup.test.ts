import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { AppStore } from '../src/main/app_store'

it('requires a verified employee session and allows re-login after expiry', async () => {
  const root = mkdtempSync(join(tmpdir(), 'login-'))
  const network = vi.spyOn(globalThis, 'fetch')
  try {
    const safeStorage = {
      encryptString: (value: string) => Buffer.from(value),
      decryptString: (value: Buffer) => value.toString(),
    }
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
