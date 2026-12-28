import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, it, expect, vi } from 'vitest'
import { AppStore } from '../src/main/app_store'
import { ProjectAssetsStore } from '../src/main/project/project_assets'
import type { WorkData } from '../src/main/project/team_client'

let root: string
const project = 'pc'
const safeStorage = {
  encryptString: (value: string) => Buffer.from(value),
  decryptString: (b: Buffer) => b.toString(),
}
const apps: AppStore[] = []
const stores: ProjectAssetsStore[] = []
const start = () => {
  const app = new AppStore({ storeRoot: root, safeStorage })
  apps.push(app)
  app.load()
  return app
}
const remote = {
  name: '纪要.md',
  kind: 'file' as const,
  id: 'doc',
  version: 1,
  updatedAt: 1,
  size: 3,
  parent: '',
}
const change = { op: 'asset_save', project, id: 'doc', version: 1, text: '离线正文' }
const read = { op: 'asset_read', id: 'doc', project }
const encode = (text: string) => Buffer.from(text).toString('base64')
const create = (request: (body: WorkData) => Promise<WorkData>, scope = 'a') => {
  const store = new ProjectAssetsStore(root, scope, project, request, () => {})
  stores.push(store)
  return store
}
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'asset-sync-'))
})
afterEach(async () => {
  for (const app of apps.splice(0)) app.projects.close()
  for (const store of stores.splice(0)) store.close()
  vi.unstubAllGlobals()
  await rm(root, { recursive: true, force: true, maxRetries: 4 })
})

it('keeps local edits responsive during a stalled upload and replays the original bytes in order', async () => {
  const calls: WorkData[] = []
  let release!: () => void
  const hold = new Promise<void>((resolve) => {
    release = resolve
  })
  const store = create(async (body) => {
    calls.push(body)
    if (calls.length === 1) await hold
    return { seq: body.seq, mutation: body.mutation }
  })
  await store.update(true, [])
  const folder = await store.run({ op: 'asset_create', kind: 'folder', name: '资料' })
  const file = await store.run({ op: 'asset_create', parent: folder.id, kind: 'file', name: '纪要.md' })
  await vi.waitFor(() => expect(calls.length).toBe(1))
  await store.run({ ...change, id: file.id })
  expect(await store.run({ ...read, id: file.id })).toMatchObject({ version: 2, data: encode(change.text) })
  const second = await store.run({
    op: 'asset_create',
    parent: folder.id,
    kind: 'file',
    name: '2.pdf',
    confirm: true,
    data: encode('%PDF'),
  })
  await store.run({ op: 'asset_reorder', parent: folder.id, ids: [second.id, file.id] })
  const versions = Object.fromEntries(store.snapshot().assets.map((a) => [a.id, a.version]))
  await expect(store.run({ op: 'asset_delete', id: folder.id, versions: {}, confirm: true })).rejects.toThrow(
    '变化',
  )
  await store.run({ op: 'asset_delete', id: folder.id, versions, confirm: true })
  expect(store.snapshot().assets).toEqual([])
  expect(calls.length).toBe(1)
  release()
  await vi.waitFor(() => expect(store.snapshot().assetStatus).toBe('已同步'))
  expect(calls.map((a) => a.seq)).toEqual([1, 2, 3, 4, 5, 6])
  expect(calls.map((a) => (a.change as WorkData).op)).toEqual([
    'asset_create',
    'asset_create',
    'asset_save',
    'asset_create',
    'asset_reorder',
    'asset_delete',
  ])
})

it('imports, saves and downloads documents beyond 10 MiB without truncation', async () => {
  const text = 'a'.repeat(11 * 1024 * 1024)
  const data = encode(text)
  const local = new ProjectAssetsStore(root, 'a', null, null, () => {})
  stores.push(local)
  await local.update(true)
  const { id } = await local.run({ op: 'asset_create', kind: 'file', name: '资料.md', data, confirm: true })
  expect((await local.run({ op: 'asset_read', id })).data === data).toBe(true)
  await local.run({ ...change, id, text: text + '末尾' })
  expect(local.snapshot().assets[0].size).toBe(Buffer.byteLength(text + '末尾'))

  const team = create(async () => ({ version: 1, bytes: Buffer.from(text) }))
  await team.update(false, [{ ...remote, size: text.length }])
  await vi.waitFor(() => expect(team.snapshot().assetStatus).toBe('已同步'), { timeout: 5000 })
  expect((await team.run(read)).data === data).toBe(true)
})

it('restores an offline desktop session and retries the same mutation after a lost response', async () => {
  const uploads: WorkData[] = []
  let offline = false,
    member = true
  const api = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    if (offline) throw TypeError('offline')
    if (body.op === 'login') return Response.json({ token: 'token', me: 'u', workspaceId: 1 })
    if (body.op === 'list')
      return Response.json({
        me: 'u',
        account: { name: 'u' },
        projects: member
          ? [{ id: project, title: '团队项目', owner: 'u', members: ['u'], assets: [remote] }]
          : [],
      })
    if (body.op === 'asset_read') return Response.json({ version: 1, data: encode('abc') })
    if (body.op === 'asset_sync') {
      uploads.push(body)
      if (uploads.length === 1) throw TypeError('lost')
      return Response.json({ seq: body.seq, mutation: body.mutation })
    }
    throw Error(body.op)
  })
  vi.stubGlobal('fetch', api)
  const first = start()
  await first.changeService('https://team.example')
  await first.requestWork({ op: 'login' })
  const status = (app: AppStore) => (app.projects.work.projects ?? [])[0]?.assetStatus
  await vi.waitFor(() => expect(status(first)).toBe('已同步'))
  const before = api.mock.calls.length
  expect(await first.requestWork(read)).toEqual({ version: 1, data: encode('abc') })
  await first.requestWork(change)
  expect(api.mock.calls.length).toBe(before)
  await vi.waitFor(() => expect(status(first)).toContain('等待联网'))
  first.projects.close()
  offline = true
  const restarted = start()
  await restarted.projects.refresh()
  expect(await restarted.requestWork(read)).toEqual({ version: 2, data: encode(change.text) })
  await restarted.requestWork({ ...change, text: '重启继续改', version: 2 })
  expect(uploads.length).toBe(1)
  offline = false
  await restarted.projects.refresh()
  await vi.waitFor(() => expect(status(restarted)).toBe('已同步'))
  expect(uploads[0]).toEqual(uploads[1])
  expect(uploads[2].change).toMatchObject({ text: '重启继续改', version: 2 })
  member = false
  await restarted.projects.refresh()
  await expect(restarted.requestWork(read)).rejects.toThrow('项目不存在')
  restarted.projects.close()
  expect(start().projects.work.projects).toEqual([])
})

it('preserves the last complete copy while downloading updates, and isolates employees and roles', async () => {
  const store = create(async () => ({ version: 1, bytes: Buffer.from('abc') }))
  await store.update(false, [remote])
  await vi.waitFor(() => expect(store.snapshot().assetStatus).toBe('已同步'))
  await expect(store.run(change)).rejects.toThrow('只读')
  await store.update(false, [{ ...remote, version: 2 }])
  await vi.waitFor(() => expect(store.snapshot().assetStatus).toContain('下载未完成'))
  expect(await store.run(read)).toMatchObject({ version: 1, data: encode('abc') })
  const other = create(async () => ({}), 'b')
  await other.update(true)
  await expect(other.run(read)).rejects.toThrow('不存在')
})

it('keeps a conflicting version local and rejects invalid or unauthorized operations', async () => {
  let version = 1
  const store = create(async (body) => {
    if (body.op === 'asset_read') return { version, bytes: Buffer.from(version === 1 ? 'abc' : 'xyz') }
    version = 2
    return { conflict: '文件已更新', assets: [{ ...remote, version }] }
  })
  await store.update(true, [remote])
  await vi.waitFor(() => expect(store.snapshot().assetStatus).toBe('已同步'))
  await expect(store.run({ op: 'asset_create', kind: 'file', name: '../文件.md' })).rejects.toThrow('无效')
  await expect(
    store.run({ op: 'asset_create', kind: 'file', name: '文件.md', data: encode('abc') }),
  ).rejects.toThrow('确认')
  await store.run(change)
  await expect(store.run(change)).rejects.toThrow('已更新')
  await vi.waitFor(() => expect(store.snapshot().assetStatus).toContain('冲突'))
  await store.update(true, [{ ...remote, version: 2 }], store.generation)
  expect(await store.run(read)).toMatchObject({ version: 2, data: encode(change.text) })
  const resolve = { op: 'asset_resolve', last: store.snapshot().assetConflict?.last, confirm: true }
  await expect(store.run({ ...resolve, last: 'stale' })).rejects.toThrow('变化')
  const { backup } = (await store.run(resolve)) as { backup: string }
  expect(await readFile(join(backup, '1-纪要.md'), 'utf8')).toBe(change.text)
  await vi.waitFor(() => expect(store.snapshot().assetStatus).toBe('已同步'))
  expect(await store.run(read)).toMatchObject({ version: 2, data: encode('xyz') })
})

it('persists offline subtree moves, rejects cycles and collisions, and syncs after restart', async () => {
  const calls: WorkData[] = []
  const send = async (body: WorkData) => {
    calls.push(body)
    return { seq: body.seq, mutation: body.mutation }
  }
  const store = create(send)
  await store.update(true)
  const make = async (name: string, parent = '', kind = 'folder') =>
    String((await store.run({ op: 'asset_create', name, kind, parent })).id)
  const a = await make('研发'),
    b = await make('归档'),
    c = await make('文档', a),
    d = await make('文档', b)
  const file = await make('验收.md', c, 'file')
  await store.run({ ...change, id: file })
  const move = (id: string, from: string, parent: string, ids: string[]) =>
    store.run({ op: 'asset_move', id, from, parent, ids })
  await expect(move(a, '', c, [file, a])).rejects.toThrow('下级')
  await expect(move(c, a, b, [d, c])).rejects.toThrow('同名')
  await expect(move(c, a, file, [c])).rejects.toThrow('目标文件夹')
  await expect(move(a, '', b, [a])).rejects.toThrow('目录内容')
  await move(a, '', b, [a, d])
  await expect(move(a, '', '', [a, b])).rejects.toThrow('位置')
  expect(calls).toHaveLength(0)
  store.close()
  const restarted = create(send)
  await restarted.update(true)
  expect(restarted.snapshot().assets.find((item) => item.id === a)).toMatchObject({ parent: b, sortIndex: 1 })
  expect(restarted.snapshot().assets.find((item) => item.id === c)?.parent).toBe(a)
  expect(await restarted.run({ ...read, id: file })).toEqual({ version: 2, data: encode(change.text) })
  await restarted.update(true, [])
  await vi.waitFor(() => expect(restarted.snapshot().assetStatus).toBe('已同步'), { timeout: 3000 })
  expect(calls.at(-1)?.change).toEqual({ op: 'asset_move', id: a, from: '', parent: b, ids: [a, d] })
})
