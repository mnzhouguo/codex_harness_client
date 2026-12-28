import { config } from '../../core/client_config'
import type { LibraryMarks } from '../../shared/models/library'
import { createHash, randomUUID } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { validDestination, type Asset } from '../../shared/models/project_asset'
import type { WorkData } from './team_client'

type Entry = Asset & { blob?: string; incoming?: Asset }
type Change = { mutation: string; body: WorkData; blob?: string; name?: string }
type Manifest = LibraryMarks & { device: string; seq: number; items: Entry[]; queue: Change[] }
type Request = (body: WorkData, file?: string) => Promise<WorkData>
const markdown = /\.(md|markdown)$/i
const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const blobs = (state: Manifest) => new Set([...state.items, ...state.queue].map((item) => item.blob))

export class ProjectAssetsStore {
  private dir: string
  private state: Manifest = { device: randomUUID(), seq: 0, items: [], queue: [] }
  private tail = Promise.resolve()
  private timer?: NodeJS.Timeout
  private syncing = false
  private stopped = false
  private writable = false
  private conflict?: { message: string; assets: Asset[] }
  private issue = ''
  private localError = ''
  private online = false
  private revision = 0
  private readonly ready: Promise<void>

  constructor(
    root: string,
    scope: string,
    private project: string | null,
    private request: Request | null,
    private changed: () => void,
  ) {
    this.dir = project === null
      ? join(root, 'personal-assets', hash(scope))
      : join(root, 'project-assets', hash(scope), hash(project))
    this.ready = this.load().catch((e) => {
      this.localError = '无法打开本机资产目录：' + String(e)
    })
  }

  private async load() {
    await mkdir(this.dir, { recursive: true })
    try {
      this.state = JSON.parse(await readFile(join(this.dir, 'index.json'), 'utf8'))
      if (!Array.isArray(this.state.items) || !Array.isArray(this.state.queue)) throw Error('本机索引无效')
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    }
  }

  // Only disk operations enter this queue. A pending HTTP request never holds it.
  private local<T>(operation: () => Promise<T>) {
    const result = this.tail.then(async () => {
      await this.ready
      if (this.stopped) throw Error('项目已关闭')
      if (this.localError) throw Error(this.localError)
      return operation()
    })
    this.tail = result.then(
      () => {},
      () => {},
    )
    return result
  }

  private path(blob: string) {
    if (!/^[a-f0-9-]{36}$/.test(blob)) throw Error('无效的本机文件编号')
    return join(this.dir, blob)
  }

  private async commit(next: Manifest, data?: { blob: string; bytes: Buffer }) {
    const tmp = join(this.dir, 'index.' + process.pid + '.tmp')
    try {
      if (data) await writeFile(this.path(data.blob), data.bytes, { flag: 'wx' })
      await writeFile(tmp, JSON.stringify(next), 'utf8')
      if (this.stopped) throw Error('项目已关闭')
      await rename(tmp, join(this.dir, 'index.json'))
    } catch (e) {
      await unlink(tmp).catch(() => {})
      if (data && (e as NodeJS.ErrnoException).code !== 'EEXIST')
        await unlink(this.path(data.blob)).catch(() => {})
      throw e
    }
    const old = blobs(this.state)
    this.state = next
    const keep = blobs(next)
    for (const key of old) if (key && !keep.has(key)) void unlink(this.path(key)).catch(() => {})
    this.changed()
  }

  marks(): LibraryMarks {
    return { visits: this.state.visits, favorites: this.state.favorites }
  }

  visit(key: string) {
    return this.local(async () => {
      const visits = { ...this.state.visits, [key]: Date.now() }
      await this.commit({ ...this.state, visits })
    })
  }

  snapshot() {
    if (this.localError) return { assets: [], assetStatus: this.localError }
    const assets = this.state.items.map(({ blob, incoming, ...item }) => ({
      ...item,
      available: item.kind === 'folder' || !!blob,
    }))
    const pending = this.state.queue.length
    const missing = this.state.items.filter((a) => a.kind === 'file' && (!a.blob || a.incoming)).length
    const assetStatus =
      this.conflict?.message ||
      this.issue ||
      (pending
        ? '已存本机 · 待同步 ' + pending + ' 项'
        : missing
          ? '待下载 ' + missing + ' 个文件'
          : this.online
            ? '已同步'
            : '本机副本')
    return {
      assets,
      assetStatus,
      assetConflict:
        this.conflict && pending ? { count: pending, last: this.state.queue.at(-1)?.mutation } : undefined,
    }
  }

  get generation() {
    return this.revision
  }

  async update(writable: boolean, remote?: Asset[], generation = 0) {
    if (this.project === null && remote) throw Error('个人资料不支持同步')
    this.writable = writable
    this.online = !!remote
    await this.ready
    if (this.stopped || this.localError) return
    if (remote && this.conflict && generation === this.revision) this.conflict.assets = remote
    if (remote && generation === this.revision && !this.state.queue.length) {
      await this.local(async () => {
        if (generation !== this.revision || this.state.queue.length) return
        const old = new Map(this.state.items.map((a) => [a.id, a]))
        const items = remote.map((a) => {
          const previous = old.get(a.id)
          // Keep the last complete version readable until its replacement is on disk.
          if (previous?.blob && previous.version !== a.version) return { ...previous, incoming: a }
          return { ...a, blob: previous?.blob }
        })
        if (JSON.stringify(items) !== JSON.stringify(this.state.items))
          await this.commit({ ...this.state, items })
      })
    }
    if (remote) {
      clearTimeout(this.timer)
      this.timer = undefined
      if (
        this.issue ||
        this.state.queue.length ||
        this.state.items.some((a) => a.kind === 'file' && (!a.blob || a.incoming))
      )
        this.schedule()
    }
  }

  close() {
    this.stopped = true
    clearTimeout(this.timer)
  }

  private async resolveConflict(input: WorkData) {
    const { queue } = this.state
    if (!this.conflict || input.confirm !== true || input.last !== queue.at(-1)?.mutation)
      throw Error('待同步内容已变化，请重新确认')
    let backup = ''
    const files = queue.filter((c) => c.blob)
    if (files.length) {
      const root = join(this.dir, 'conflicts')
      await mkdir(root, { recursive: true })
      backup = await mkdtemp(join(root, 'backup-'))
      for (const [i, change] of files.entries()) {
        const name = (change.name || '文档.md').replace(/[<>:"/\\|?*]/g, '_')
        await copyFile(this.path(change.blob!), join(backup, i + 1 + '-' + name))
      }
    }
    const previous = new Map(this.state.items.map((a) => [a.id, a]))
    const edited = new Set(queue.map((c) => c.body.id))
    const items = this.conflict.assets.map((item) => {
      const old = previous.get(item.id)
      return !edited.has(item.id) && old?.version === item.version ? { ...item, blob: old?.blob } : item
    })
    await this.commit({ ...this.state, queue: [], items })
    this.conflict = undefined
    this.issue = ''
    this.revision++
    this.changed()
    this.schedule()
    return { backup }
  }

  run(input: WorkData): Promise<WorkData> {
    return this.local(async () => {
      const { items, queue } = this.state
      const item = items.find((a) => a.id === input.id)
      if (input.op === 'asset_read') {
        if (item?.kind !== 'file') throw Error('文件不存在或已移除')
        if (!item.blob) throw Error('文件还未下载到本机')
        return { version: item.version, data: await readFile(this.path(item.blob), 'base64') }
      }
      if (!this.writable) throw Error('项目只读，无法修改资产')
      if (input.op === 'asset_resolve') return this.resolveConflict(input)
      if (this.project === null && input.op === 'asset_favorite') {
        const { keys, favorite } = input
        if (!Array.isArray(keys) || keys.some((k) => typeof k !== 'string') || typeof favorite !== 'boolean')
          throw Error('无效的收藏参数')
        const favorites = new Set(this.state.favorites)
        for (const key of keys) favorite ? favorites.add(key) : favorites.delete(key)
        await this.commit({ ...this.state, favorites: [...favorites] })
        return { ok: true }
      }
      const now = Date.now()
      let next = items
      let body: WorkData
      let data: { blob: string; bytes: Buffer } | undefined
      if (input.op === 'asset_create') {
        const parent = input.parent ?? ''
        const name = String(input.name ?? '').trim()
        const kind = input.kind
        if (!name || name.length > 120 || /[<>:"/\\|?*\x00-\x1f]|\.$/.test(name)) throw Error('名称无效')
        if (kind !== 'file' && kind !== 'folder') throw Error('类型无效')
        if (parent !== '' && !items.some((a) => a.id === parent && a.kind === 'folder'))
          throw Error('目标文件夹不存在')
        if (items.some((a) => (a.parent ?? '') === parent && a.name.toLowerCase() === name.toLowerCase()))
          throw Error('此目录已有同名文件或文件夹')
        if (kind === 'file') {
          if (!/\.(md|markdown|pdf|docx?|xlsx?|pptx?)$/i.test(name)) throw Error('不支持此文件格式')
          if (input.data === undefined ? !markdown.test(name) : input.confirm !== true)
            throw Error('请确认共享文件')
          const encoded = String(input.data ?? '')
          const bytes = Buffer.from(encoded, 'base64')
          if (bytes.toString('base64') !== encoded) throw Error('文件内容无效')
          if (markdown.test(name)) new TextDecoder('utf-8', { fatal: true }).decode(bytes)
          else if (!bytes.length) throw Error('不能上传空文档')
          data = { blob: randomUUID(), bytes }
        }
        const id = randomUUID()
        next = [
          {
            id,
            name,
            kind,
            parent: String(parent),
            updatedAt: now,
            size: data?.bytes.length ?? 0,
            version: 1,
            blob: data?.blob,
          },
          ...items,
        ]
        body = { op: input.op, id, name, kind, parent, confirm: true }
      } else if (input.op === 'asset_save') {
        if (
          !item ||
          item.kind !== 'file' ||
          !item.blob ||
          !markdown.test(item.name) ||
          typeof input.text !== 'string'
        )
          throw Error('只允许编辑本机 Markdown')
        if (!item.version || input.version !== item.version) throw Error('文件已更新，请先保留草稿并重新加载')
        const bytes = Buffer.from(input.text)
        data = { blob: randomUUID(), bytes }
        const saved = {
          ...item,
          blob: data.blob,
          updatedAt: now,
          size: bytes.length,
          version: item.version + 1,
        }
        next = items.map((a) => (a === item ? saved : a))
        body = { op: input.op, id: item.id, version: item.version, confirm: true }
      } else if (input.op === 'asset_reorder' || input.op === 'asset_move') {
        const { parent, ids } = input
        if (typeof parent !== 'string' || !Array.isArray(ids)) throw Error('目录参数无效')
        const siblings = items.filter((a) => (a.parent ?? '') === parent)
        body = { op: input.op, parent, ids }
        if (input.op === 'asset_move') {
          if (!item || input.from !== (item.parent ?? '') || parent === input.from)
            throw Error('文件位置已变化')
          if (!validDestination(items, item.id, parent))
            throw Error('目标文件夹不存在或不能移入自身及下级目录')
          if (siblings.some((a) => a.name.toLowerCase() === item.name.toLowerCase()))
            throw Error('目标目录已有同名文件或文件夹')
          siblings.push(item)
          body = { ...body, id: item.id, from: input.from }
        }
        const order = new Map(ids.map((id, i) => [id, i + 1]))
        if (
          ids.length !== siblings.length ||
          order.size !== ids.length ||
          !siblings.every((a) => order.has(a.id))
        )
          throw Error('目录内容已变化')
        next = items.map((a) => (order.has(a.id) ? { ...a, parent, sortIndex: order.get(a.id) } : a))
      } else if (input.op === 'asset_delete') {
        if (!item || input.confirm !== true) throw Error('请确认删除范围')
        const targets = new Set([item.id])
        for (const id of targets) for (const a of items) if (a.parent === id) targets.add(a.id)
        const versions = input.versions as Record<string, number>
        if (
          !versions ||
          targets.size !== Object.keys(versions).length ||
          items.some((a) => targets.has(a.id) && versions[a.id] !== a.version)
        )
          throw Error('文件或目录已变化，请重新确认')
        next = items.filter((a) => !targets.has(a.id))
        body = { op: input.op, id: item.id, versions, confirm: true }
      } else throw Error('不支持的资产操作')
      const change = {
        mutation: randomUUID(),
        body,
        blob: data?.blob,
        name: item?.name ?? String(body.name ?? ''),
      }
      await this.commit({ ...this.state, items: next, queue: this.project === null ? [] : [...queue, change] }, data)
      this.revision++
      this.schedule()
      return { ok: true, id: body.id, version: next.find((a) => a.id === body.id)?.version }
    })
  }

  private schedule(delay = 100) {
    if (this.stopped || this.conflict || this.syncing || this.timer || !this.online || this.localError) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.sync()
    }, delay)
    this.timer.unref()
  }

  private async upload(change: Change) {
    const { device, seq } = this.state
    const { mutation, body, blob } = change
    if (!this.request) throw Error('个人资料不支持同步')
    const response = await this.request(
      {
        op: 'asset_sync',
        project: this.project,
        device,
        mutation,
        seq: seq + 1,
        change: { ...body },
      },
      blob ? this.path(blob) : undefined,
    )
    if (typeof response.conflict === 'string' && Array.isArray(response.assets)) {
      this.conflict = { message: '同步冲突：' + response.conflict, assets: response.assets }
      return
    }
    if (response.seq !== seq + 1 || response.mutation !== mutation) throw Error('同步回执无效')
    await this.local(async () => {
      await this.commit({ ...this.state, seq: seq + 1, queue: this.state.queue.slice(1) })
      this.revision++
    })
  }

  private async download(item: Entry) {
    const remote = item.incoming ?? item
    if (!this.request) throw Error('个人资料不支持同步')
    const result = await this.request({ op: 'asset_read', project: this.project, id: item.id })
    if (result.version !== remote.version || !(result.bytes instanceof Uint8Array))
      throw Error('云端文件版本已变化')
    const bytes = Buffer.from(result.bytes.buffer, result.bytes.byteOffset, result.bytes.byteLength)
    if (bytes.length !== Number(remote.size)) throw Error('云端文件大小异常')
    await this.local(async () => {
      if (!this.state.items.includes(item)) return
      const blob = randomUUID()
      const items = this.state.items.map((a) =>
        a === item ? { ...remote, parent: a.parent, sortIndex: a.sortIndex, blob } : a,
      )
      await this.commit({ ...this.state, items }, { blob, bytes })
    })
  }

  private async sync() {
    this.syncing = true
    const failed = new Set<string>()
    this.issue = ''
    try {
      while (!this.stopped && this.online && !this.conflict) {
        const change = this.state.queue[0]
        if (change) {
          if (!this.writable) throw Error('管理权限已变更，本机修改尚未同步')
          await this.upload(change)
        } else {
          const file = this.state.items.find(
            (a) => a.kind === 'file' && (!a.blob || a.incoming) && !failed.has(a.id),
          )
          if (!file) break
          try {
            await this.download(file)
          } catch {
            failed.add(file.id)
            this.issue = '下载未完成，将自动重试'
          }
        }
      }
    } catch (e) {
      this.issue =
        e instanceof TypeError
          ? '已存本机 · 等待联网同步'
          : '已存本机 · 同步未完成：' + (e instanceof Error ? e.message : String(e))
    } finally {
      this.syncing = false
      if (!this.stopped) {
        this.changed()
        if (this.issue) this.schedule(config.team.retryMs)
      }
    }
  }
}
