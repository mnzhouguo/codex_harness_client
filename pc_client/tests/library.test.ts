import { mkdtemp, mkdir, rm, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AppStore } from '../src/main/app_store'
import { TeamClient } from '../src/main/project/team_client'
import { assetKey } from '../src/shared/models/library'
import { createTimelineItem } from '../src/shared/models/message'

let root: string
let app: AppStore
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'library-'))
  app = new AppStore({ storeRoot: root })
  app.load()
})
afterEach(async () => {
  await app.dispose()
  await rm(root, { recursive: true, force: true, maxRetries: 3 })
})

it('groups real outputs by conversation and omits attachments, inputs and missing or external files', async () => {
  const cwd = join(root, 'demo')
  await mkdir(join(cwd, '.chat-attachments'), { recursive: true })
  const start = new Date(Date.now() - 1000).toISOString()
  for (const path of ['new.md', '报告 1.csv', '.chat-attachments/upload.md', 'input.md', '../other.txt']) {
    await writeFile(join(cwd, path), 'demo')
  }
  await utimes(join(cwd, 'input.md'), 1, 1)
  const chat = app.chats.active()!
  chat.environment.cwd = cwd
  chat.updatedAt = new Date(Date.now() + 1000).toISOString()
  chat.messages = [
    createTimelineItem({
      id: '1',
      kind: 'fileChange',
      createdAt: start,
      paths: ['new.md', '../other.txt', 'missing.md', '.chat-attachments/upload.md'],
    }),
    createTimelineItem({
      id: '2',
      kind: 'assistantText',
      text: '[报告](报告%201.csv) [同一份](new.md) [输入](input.md)',
    }),
  ]
  const files = await app.workspace.outputs([chat])
  expect(files.map((f) => f.name).sort()).toEqual(['new.md', '报告 1.csv'])
  expect(files.every((f) => f.conversation === chat.id)).toBe(true)
})

it('keeps private documents, visits and stars across sessions without uploading or leaking to another employee', async () => {
  const team = new TeamClient('http://localhost')
  const transfer = vi.spyOn(team, 'transferAsset')
  const attach = (me: string) => app.projects.attach(team, { me, projects: [] })
  await attach('a')
  const create = { op: 'asset_create', project: null, kind: 'file', name: '草稿.md' }
  const { id } = await app.projects.request(create)
  const key = assetKey(null, String(id))
  const read = { op: 'asset_read', project: null, id }
  await app.projects.request({ op: 'asset_save', project: null, id, text: '仅自己可见', version: 1 })
  await app.projects.request(read)
  await app.projects.request({ op: 'asset_favorite', project: null, keys: [key], favorite: true })
  await attach('b')
  expect(app.snapshot().personal?.assets).toEqual([])
  expect(app.snapshot().personal?.favorites).toBeUndefined()
  expect(app.snapshot().personal?.visits).toBeUndefined()
  await expect(app.projects.request(read)).rejects.toThrow('文件不存在')
  await attach('a')
  expect(app.snapshot().personal?.favorites).toEqual([key])
  expect(app.snapshot().personal?.visits?.[key]).toBeGreaterThan(0)
  expect(app.snapshot().personal?.assetStatus).toBe('本机副本')
  expect(await app.projects.request(read)).toEqual({
    data: Buffer.from('仅自己可见').toString('base64'),
    version: 2,
  })
  await app.projects.request({ op: 'asset_favorite', project: null, keys: [key], favorite: false })
  expect(app.snapshot().personal?.favorites).toEqual([])
  expect(transfer).not.toHaveBeenCalled()
  app.projects.close()
  await expect(app.projects.request(create)).rejects.toThrow('请先登录')
})
