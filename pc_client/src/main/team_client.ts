import { createHash, randomUUID } from 'node:crypto'
import { basename, join } from 'node:path'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { appRootDir } from '../core/local_store'
import { assertWorkBase, type WorkData } from './work_node'

const digest = (file: Buffer) => createHash('sha256').update(file).digest('hex')
type Selection = { path: string; project: string; rev: number; kind: string; digest: string }

export class TeamClient {
  private token = ''
  private selection?: Selection
  constructor(
    private base: string,
    private space: number,
  ) {
    assertWorkBase(base)
  }

  private async fetch(query: string, body?: string | Buffer) {
    const response = await fetch(this.base.replace(/\/+$/, '') + '/api/work/team' + query, {
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(90000),
      headers: {
        'x-workspace-id': String(this.space),
        authorization: 'Bearer ' + this.token,
        'content-type': Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json',
      },
      body: typeof body === 'string' ? body : body ? new Uint8Array(body) : undefined,
    })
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
    const result = (await (await this.fetch('', JSON.stringify(data))).json()) as WorkData
    if (data.op === 'login') {
      this.token = String(result.token)
      return { me: result.me }
    }
    return result
  }
}
