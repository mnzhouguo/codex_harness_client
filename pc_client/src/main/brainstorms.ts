import { randomUUID } from 'node:crypto'
import { LocalStore } from '../core/local_store'
import type { BrainstormSession, MeetingInput } from '../shared/models/brainstorm_session'
import { DoubaoAsrClient } from './doubao_asr_client'
import type { WorkData } from './team_client'

export class Brainstorms {
  private items: BrainstormSession[] = []
  private recording?: { token: string; id: string; client: DoubaoAsrClient }
  private pending = new Set<string>()

  constructor(
    private file: LocalStore,
    private scope: () => string,
    private changed: () => void,
  ) {}

  load() {
    const raw = this.file.read()
    if (raw) this.items = JSON.parse(raw).items ?? []
  }

  list() {
    const scope = this.scope()
    return scope
      ? this.items
          .filter((m) => !m.scope || m.scope === scope)
          .map((m) => (this.pending.has(m.id) ? { ...m, organizing: true } : m))
      : []
  }

  private editable(id: unknown) {
    const item = this.list().find((m) => m.id === id)
    if (!item || item.status === 'committed') throw Error('会议不存在或已入库')
    if (this.pending.has(item.id)) throw Error('正在整理，请稍后再试')
    if (this.recording?.id === id) throw Error('请先停止录音')
    return item
  }

  private write(item: BrainstormSession) {
    const updated = { ...item, scope: this.scope(), updatedAt: new Date().toISOString() }
    const items = [updated, ...this.items.filter((m) => m.id !== item.id)]
    this.file.write(JSON.stringify({ items }))
    this.items = items
    this.changed()
  }

  save(value: unknown, work: WorkData) {
    const input = value as MeetingInput
    const scope = this.scope()
    if (
      !scope ||
      typeof input?.title !== 'string' ||
      !input.title.trim() ||
      input.title.length > 100 ||
      typeof input.transcript !== 'string' ||
      typeof input.projectId !== 'string'
    )
      throw Error('请检查会议主题和原文')
    const old = input.id === undefined ? undefined : this.editable(input.id)
    const projectId = input.projectId || undefined
    const project = (work.projects as WorkData[] | undefined)?.find((p) => p.id === projectId)
    if (projectId && !project && projectId !== old?.projectId) throw Error('项目不可用，请重新选择')
    const transcript = input.transcript.trim()
    const item: BrainstormSession = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      updatedAt: '',
      minutesMd: '',
      todos: [],
      ...old,
      title: input.title.trim(),
      transcript,
      projectId,
      projectTitle: projectId ? String(project?.title ?? old?.projectTitle ?? '') : undefined,
    }
    if (transcript !== old?.transcript) item.status = 'draft'
    this.write(item)
    return item.id
  }

  pick(id: unknown, index: unknown, selected: unknown) {
    const item = this.editable(id)
    if (
      item.status !== 'ended' ||
      typeof index !== 'number' ||
      !item.todos[index] ||
      typeof selected !== 'boolean'
    )
      throw Error('行动项已变化，请重新核对')
    const todos = item.todos.slice()
    todos[index] = { ...todos[index], selected }
    this.write({ ...item, todos })
  }

  async summarize(
    id: unknown,
    run: (text: string) => Promise<Pick<BrainstormSession, 'minutesMd' | 'todos'>>,
  ) {
    const item = this.editable(id)
    if (!item.transcript.trim()) throw Error('请先录音或填写会议原文')
    this.pending.add(item.id)
    this.changed()
    const scope = this.scope()
    try {
      const result = await run(item.transcript)
      if (this.scope() !== scope) throw Error('账号已切换')
      this.write({ ...item, ...result, status: 'ended' })
    } finally {
      this.pending.delete(item.id)
      this.changed()
    }
  }

  async start(id: unknown, token: unknown, key: string) {
    const item = this.editable(id)
    if (this.recording || typeof token !== 'string' || !token) throw Error('请先结束上一次录音')
    const client = new DoubaoAsrClient()
    const scope = this.scope()
    this.recording = { id: item.id, token, client }
    try {
      await client.start(
        key,
        (text) => {
          if (scope !== this.scope() || this.recording?.client !== client) return
          // 豆包返回本轮完整转写，不能逐条追加。
          const transcript = [item.transcript, text].filter(Boolean).join('\n')
          this.write({ ...item, transcript, status: 'draft' })
        },
        () => {
          if (this.recording?.client === client) this.recording = undefined
        },
      )
    } catch (error) {
      if (this.recording?.client === client) this.recording = undefined
      throw error
    }
  }

  send(pcm: unknown, token: unknown) {
    if (!(pcm instanceof Uint8Array) || !this.recording || this.recording.token !== token)
      throw Error('录音已结束')
    this.recording.client.sendPcm(Buffer.from(pcm))
  }

  async stop(token: unknown) {
    const recording = this.recording
    if (!recording || token !== recording.token) return
    try {
      await recording.client.stop()
    } finally {
      if (this.recording === recording) this.recording = undefined
    }
  }

  disconnect() {
    void this.stop(this.recording?.token).catch(() => {})
  }
}
