import { afterEach, expect, it, vi } from 'vitest'
import type { AppStore } from '../src/main/app_store'
import { meetingUrl } from '../src/main/meeting/project_meeting'
import { localDocument, projectDocuments } from '../src/main/meeting/share_documents'

afterEach(() => vi.unstubAllGlobals())

function setup(roomProtocol = 4) {
  const request = vi.fn(async (input) => input.op === 'room_send' ? { id: 71 } : { ticket: 'one-use', space: 8 })
  const store = { projects: { work: { roomProtocol }, request } } as unknown as AppStore
  vi.stubGlobal('fetch', async () => Response.json({ ready: true }))
  return { request, open: (value: string | number) => meetingUrl(store, 'member', 'project', value) }
}

it('only sends the invitation to the project and puts the short-lived ticket in the fragment', async () => {
  const { request, open } = setup()
  const url = new URL(await open('  复盘  '))
  expect(request).toHaveBeenCalledTimes(2)
  expect(request.mock.calls[0][0]).toMatchObject({ scope: 'member', project: 'project', op: 'room_send', body: '【视频会议】复盘' })
  expect(request.mock.calls[1][0]).toEqual({ scope: 'member', project: 'project', op: 'room_meeting', id: 71 })
  expect(url.search).toBe('')
  expect(url.hash).toBe('#ticket=one-use&space=8')
  request.mockClear()
  await open(71)
  expect(request).toHaveBeenCalledTimes(1)
})

it('does not post messages with invalid input or when either service is unavailable', async () => {
  await expect(setup(3).open('复盘')).rejects.toThrow('升级')
  const { request, open } = setup()
  await expect(open('  ')).rejects.toThrow('主题')
  await expect(open(-1)).rejects.toThrow('邀请')
  vi.stubGlobal('fetch', async () => Response.error())
  await expect(open('复盘')).rejects.toThrow('无法连接')
  expect(request).not.toHaveBeenCalled()
})

it('only presents supported project files from the current scope and version', async () => {
  const item = {kind:'file', name:'示范.pdf', id:'file', size:123, version:1, parent:'folder'}
  const assets = [{kind:'folder', id:'folder', name:'示范'},item,
    {...item, size:33*1024*1024}, {...item, name:'run.exe'}]
  const request = vi.fn().mockResolvedValue({version:1, data:'ZmlsZQ=='})
  const store = {projects:{scope:'member', work:{projects:[{id:'project', assets}]}, request}} as unknown as AppStore
  expect(projectDocuments(store,'other','project')).toEqual([])
  expect(projectDocuments(store,'member','other')).toEqual([])
  const docs = projectDocuments(store,'member','project')
  expect(docs).toMatchObject([{name:'示范.pdf', source:'示范'}])
  expect(request).not.toHaveBeenCalled()
  await expect(docs[0].read()).resolves.toBe('ZmlsZQ==')
  expect(request).toHaveBeenCalledWith({op:'asset_read',project:'project',scope:'member',id:'file'})
  request.mockResolvedValueOnce({version:2, data:'bmV3'})
  await expect(docs[0].read()).rejects.toThrow('文档已变化')
  Object.assign(store.projects, {scope:'other'})
  await expect(docs[0].read()).rejects.toThrow('项目身份已变化')
})

it('imports a local document without exposing its path and rejects unsupported types', async () => {
  const file = localDocument('tests/fixtures/投屏示范.txt')
  expect(file.name).toBe('投屏示范.txt')
  expect(Buffer.from(await file.read(),'base64').toString()).toContain('会前演示')
  await expect(localDocument('package.json').read()).rejects.toThrow()
})
