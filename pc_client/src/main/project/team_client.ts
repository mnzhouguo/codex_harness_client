import WebSocket from 'ws'
import { config, serviceUrl } from '../../core/client_config'
import type { WorkSnapshot } from '../../shared/models/project'
import type { Worker, WorkerOptions } from 'node:worker_threads'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'

export type WorkData = Record<string, unknown>

export function assertWorkBase(base: string): void {
  serviceUrl(base, 'team')
}
export function isProjectMember(project: WorkData, me: unknown) {
  if (typeof me !== 'string' || !me) return false
  return (
    [project.owner, project.developer, project.tester].includes(me) ||
    [project.members, project.managers].some((ids) => Array.isArray(ids) && ids.includes(me))
  )
}

export class TeamClient {
  onExpired?: () => void
  createAssetWorker?: (options: WorkerOptions) => Worker
  private worker?: Worker
  private transfers = new Map<
    string,
    { resolve: (value: WorkData) => void; reject: (error: Error) => void }
  >()
  constructor(
    private base: string,
    private space?: number,
    private token = '',
  ) {
    assertWorkBase(base)
  }

  watchRooms(update: (connected: boolean) => void) {
    const url = new URL(this.base.replace(/\/+$/, '') + config.team.route + '/rooms')
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    let socket: WebSocket
    let timer: NodeJS.Timeout
    let flush: NodeJS.Timeout | undefined
    let last = 0
    // 空闲后立即推送第一条，连续到达的更新在 40 ms 内合并。
    const deliver = () => {
      flush = undefined
      last = Date.now()
      update(true)
    }
    let stopped = false
    let delay = 1000
    const connect = () => {
      socket = new WebSocket(url, { handshakeTimeout: 10000, headers: {
        authorization: 'Bearer ' + this.token, 'x-workspace-id': String(this.space),
      } })
      const heartbeat = () => {
        clearTimeout(timer)
        timer = setTimeout(() => socket.terminate(), 60000)
      }
      socket.on('open', () => { delay = 1000; heartbeat(); update(true) })
      socket.on('ping', heartbeat)
      socket.on('message', () => {
        if (flush || stopped) return
        const wait = 40 - (Date.now() - last)
        if (wait <= 0) deliver()
        else flush = setTimeout(deliver, wait)
      })
      socket.on('error', () => socket.terminate())
      socket.on('close', () => {
        clearTimeout(timer)
        clearTimeout(flush)
        flush = undefined
        if (stopped) return
        update(false)
        timer = setTimeout(connect, delay + Math.random() * 500)
        delay = Math.min(delay * 2, 30000)
      })
    }
    connect()
    return () => { stopped = true; clearTimeout(flush); clearTimeout(timer); socket.terminate() }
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

  async list(): Promise<WorkSnapshot> {
    const result = await this.request({ op: 'list' })
    return result as WorkSnapshot
  }

  async request(data: WorkData): Promise<WorkData> {
    if (data.op === 'list') data = { op: 'list', scope: 'member' }
    const response = await fetch(this.base.replace(/\/+$/, '') + config.team.route, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(config.team.timeoutMs),
      headers: {
        ...(this.token && { 'x-workspace-id': String(this.space), authorization: 'Bearer ' + this.token }),
        'content-type': 'application/json',
      },
      body: JSON.stringify(data),
    })
    if (response.status === 401 && this.token) this.onExpired?.()
    if (!response.ok)
      throw new Error((((await response.json()) as WorkData).error as string) || '任务请求失败')
    const result = (await response.json()) as WorkData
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
