import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { LocalStore } from '../src/core/local_store'
import { Brainstorms } from '../src/main/meeting/brainstorms'
import { parseMinutesJson } from '../src/main/meeting/brainstorm_codex_summarizer'

let socket: EventEmitter & { readyState: number; send: ReturnType<typeof vi.fn> }
vi.mock('ws', () => ({
  default: class extends EventEmitter {
    static OPEN = 1
    readyState = 0
    send = vi.fn()
    constructor() {
      super()
      socket = this
    }
    close() {
      if (!this.readyState) queueMicrotask(() => this.emit('error', Error('closed before connection')))
      this.emit('close')
    }
  },
}))

let root: string
let scope = 'employee'
const input = { title: '测试安排', transcript: '周四测试', projectId: '' }
const work = { projects: [{ id: 'p', title: '项目周报' }] }

function fixture() {
  root = mkdtempSync(join(tmpdir(), 'meetings-'))
  scope = 'employee'
  const file = LocalStore.open('brainstorms.json', root)
  const meetings = new Brainstorms(
    file,
    () => scope,
    () => {},
  )
  return { meetings, file, id: meetings.save(input, work) }
}
afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true })
  root = ''
})

it('persists a local draft, validates projects, isolates accounts and protects archived minutes', () => {
  const { meetings, file, id } = fixture()
  expect(() => meetings.save({ ...input, id, projectId: 'unknown' }, work)).toThrow('项目不可用')
  meetings.save({ ...input, id, projectId: 'p' }, work)
  meetings.load()
  expect(meetings.list()[0]).toMatchObject({ id, projectTitle: '项目周报' })
  scope = 'another'
  expect(meetings.list()).toEqual([])
  expect(() => meetings.save({ ...input, id }, work)).toThrow()
  file.write(JSON.stringify({ items: [{ ...input, id, status: 'committed' }] }))
  meetings.load()
  expect(() => meetings.save({ ...input, id }, work)).toThrow('已入库')
})

it('keeps only verbatim evidence and preserves earlier suggestions on failure', async () => {
  const { meetings, id } = fixture()
  const summary = {
    minutesMd: '# 纪要',
    todos: [
      { title: '测试', source: '周四测试' },
      { title: '核验', source: '周五' },
    ],
  }
  await meetings.summarize(id, async (text) => parseMinutesJson(JSON.stringify(summary), text))
  meetings.pick(id, 0, true)
  await expect(meetings.summarize(id, async () => parseMinutesJson('{}'))).rejects.toThrow('纪要格式')
  expect(meetings.list()[0].todos[0]).toMatchObject({ selected: true, source: '周四测试' })
  expect(meetings.list()[0].todos[1].source).toBeUndefined()
  meetings.save({ ...input, id, transcript: '周五' }, work)
  expect(() => meetings.pick(id, 0, true)).toThrow()
})

it('handles cancellation during handshake, late errors and repeat stops', async () => {
  const { meetings, id } = fixture()
  const connecting = meetings.start(id, 'a', 'demo')
  await meetings.stop('a')
  await expect(connecting).rejects.toThrow()
  await meetings.stop('a')
  expect(() => socket.emit('error', Error('late'))).not.toThrow()
  expect(meetings.list()[0].transcript).toBe(input.transcript)
})

it('sends framed audio, replaces partial results and waits for the last sentence', async () => {
  const { meetings, id } = fixture()
  const connecting = meetings.start(id, 'b', 'demo')
  socket.readyState = 1
  socket.emit('open')
  await connecting
  await meetings.stop('wrong-token')
  meetings.send(new Uint8Array([0, 1]), 'b')
  expect(socket.send.mock.calls[1][0][1]).toBe(0x20)
  function receive(text: string, last = false) {
    const payload = Buffer.from(JSON.stringify({ result: { text } }))
    const header = Buffer.from([0x11, last ? 0x93 : 0x91, 0x10, 0, 0, 0, 0, 1, 0, 0, 0, 0])
    header.writeUInt32BE(payload.length, 8)
    socket.emit('message', Buffer.concat([header, payload]))
  }
  receive('周五')
  const ending = meetings.stop('b')
  expect(socket.send.mock.calls[2][0][1]).toBe(0x22)
  receive('周五验收', true)
  await ending
  expect(meetings.list()[0].transcript).toBe('周四测试\n周五验收')
})
