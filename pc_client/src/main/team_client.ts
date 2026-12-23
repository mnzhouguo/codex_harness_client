import type { Worker, WorkerOptions } from 'node:worker_threads'
import { createHash, randomUUID } from 'node:crypto'
import { basename, join } from 'node:path'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { appRootDir } from '../core/local_store'

export type WorkData = Record<string, unknown>

export function assertWorkBase(base: string): void {
  const uri = new URL(base)
  if (uri.protocol !== 'https:' && !['localhost', '127.0.0.1', '::1'].includes(uri.hostname)) {
    throw new Error('任务平台需要 HTTPS')
  }
}
export function isProjectMember(project: WorkData, me: unknown) {
  if (typeof me !== 'string' || !me) return false
  return (
    [project.owner, project.developer, project.tester].includes(me) ||
    [project.members, project.managers].some((ids) => Array.isArray(ids) && ids.includes(me))
  )
}

const digest = (file: Buffer) => createHash('sha256').update(file).digest('hex')
type Selection = { path: string; project: string; rev: number; kind: string; digest: string }

export class TeamClient {
  onExpired?: () => void
  createAssetWorker?: (options: WorkerOptions) => Worker
  private worker?: Worker
  private transfers = new Map<
    string,
    { resolve: (value: WorkData) => void; reject: (error: Error) => void }
  >()
  private selection?: Selection
  constructor(
    private base: string,
    private space?: number,
    private token = '',
  ) {
    assertWorkBase(base)
  }

  stopAssetWorker() {
    void this.worker?.terminate()
    this.worker = undefined
    for (const transfer of this.transfers.values()) transfer.reject(Error('同步任务已停止'))
    this.transfers.clear()
  }

  async transferAsset(body: WorkData, file?: string): Promise<WorkData> {
    if (body.op !== 'asset_sync' && body.op !== 'asset_read') throw Error('无效的资产任务')
    if (!this.createAssetWorker) {
      if (file) {
        const change = body.change as WorkData
        if (change.op === 'asset_save') change.text = await readFile(file, 'utf8')
        else change.data = await readFile(file, 'base64')
      }
      const result = await this.request(body)
      if (body.op === 'asset_read' && typeof result.data === 'string')
        return { version: result.version, bytes: Buffer.from(result.data, 'base64') }
      return result
    }
    if (!this.worker) {
      const worker = this.createAssetWorker({
        workerData: { base: this.base, space: this.space, token: this.token },
      })
      this.worker = worker
      worker.on('message', ({ id, result, error, expired }) => {
        if (this.worker !== worker) return
        if (expired) return this.onExpired?.()
        const transfer = this.transfers.get(id)
        this.transfers.delete(id)
        if (error) transfer?.reject(Error(error))
        else transfer?.resolve(result)
      })
      const stop = () => {
        if (this.worker === worker) this.stopAssetWorker()
      }
      worker.once('error', stop)
      worker.once('exit', stop)
    }
    const id = randomUUID()
    return new Promise((resolve, reject) => {
      this.transfers.set(id, { resolve, reject })
      this.worker!.postMessage({ id, body, file })
    })
  }

  private async fetch(query: string, body?: string | Buffer) {
    const response = await fetch(this.base.replace(/\/+$/, '') + '/api/work/team' + query, {
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(90000),
      headers: {
        ...(this.token && { 'x-workspace-id': String(this.space), authorization: 'Bearer ' + this.token }),
        'content-type': Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json',
      },
      body: typeof body === 'string' ? body : body ? new Uint8Array(body) : undefined,
    })
    if (response.status === 401 && this.token) this.onExpired?.()
    if (!response.ok)
      throw new Error((((await response.json()) as WorkData).error as string) || '任务请求失败')
    return response
  }

  async request(data: WorkData): Promise<WorkData> {
    if (data.op === 'discard') {
      if (this.selection?.project === data.project) this.selection = undefined
      return { message: '文件已保留在本机，未上传。' }
    }
    if (data.op === 'inspect') {
      this.selection = undefined
      const path = String(data.path)
      const allowed = data.kind === 'build' ? /\.hap$/i : /\.(png|jpe?g|webp|log|txt|md|pdf)$/i
      if (!allowed.test(path)) throw Error('仅支持签名 HAP、测试截图、日志和文档')
      const info = await stat(path)
      if (!info.isFile() || !info.size || info.size > 128 * 1024 * 1024)
        throw new Error('请选择不超过 128 MB 的文件')
      const checksum = digest(await readFile(path))
      if (data.kind === 'build' && data.expected !== checksum) throw Error('请选择本次构建生成的签名 HAP')
      this.selection = {
        path,
        digest: checksum,
        project: String(data.project),
        rev: Number(data.rev),
        kind: String(data.kind),
      }
      return { filename: basename(path), digest: checksum, size: info.size }
    }
    if (data.op === 'upload') {
      const s = this.selection
      if (
        !s ||
        data.confirm !== true ||
        data.digest !== s.digest ||
        s.project !== data.project ||
        s.rev !== data.rev ||
        s.kind !== data.kind
      )
        throw new Error('选择已过期，请重新确认文件与接收人')
      this.selection = undefined
      const bytes = await readFile(s.path)
      if (digest(bytes) !== s.digest) throw new Error('文件已变化，请重新选择')
      const query = new URLSearchParams({
        op: 'upload',
        filename: basename(s.path),
        confirm: 'yes',
        project: s.project,
        kind: s.kind,
        digest: s.digest,
        rev: String(s.rev),
      })
      return (await this.fetch('?' + query, bytes)).json() as Promise<WorkData>
    }
    if (data.op === 'download') {
      const res = await this.fetch('?op=download&id=' + encodeURIComponent(String(data.id)))
      const bytes = Buffer.from(await res.arrayBuffer())
      if (digest(bytes) !== data.digest) throw new Error('文件版本不符')
      const folder = join(appRootDir(), '交付', randomUUID())
      await mkdir(folder, { recursive: true })
      const path = join(folder, basename(String(data.filename)))
      await writeFile(path, bytes, { flag: 'wx' })
      return { path }
    }
    if (data.op === 'list') data = { op: 'list', scope: 'member' }
    const result = (await (await this.fetch('', JSON.stringify(data))).json()) as WorkData
    if (data.op === 'login') {
      if (!result.me || typeof result.token !== 'string' || !result.token) throw Error('登录响应无效')
      const space = Number(result.workspaceId)
      if (!Number.isSafeInteger(space) || space < 1) throw Error('未获取到所属空间，请检查服务端版本')
      this.space = space
      this.token = result.token
      return { me: result.me, workspaceId: space, token: this.token }
    }
    if (data.op === 'list') {
      result.projects = Array.isArray(result.projects)
        ? result.projects.filter((p) => isProjectMember(p, result.me))
        : []
    }
    return result
  }
}
