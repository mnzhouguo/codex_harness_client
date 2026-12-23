import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { appRootDir } from '../core/local_store'

export type WorkData = Record<string, unknown>

export function assertWorkBase(base: string): void {
  const uri = new URL(base)
  if (uri.protocol !== 'https:' && !['localhost', '127.0.0.1', '::1'].includes(uri.hostname)) {
    throw new Error('任务平台需要 HTTPS')
  }
}

function workFile(base: string, space: number): string {
  // Base64URL 保留末尾的 "="，身份文件名必须与旧客户端一致。
  const scope = Buffer.from(`${base}/${space}`, 'utf8')
    .toString('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
  return join(appRootDir(), `work-${scope}.json`)
}

function randomId(): string {
  return randomBytes(32).toString('hex')
}

function loadWorkAuth(base: string, space: number): { key: string; device: string } {
  const file = workFile(base, space)
  const saved = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as WorkData) : {}
  const auth = {
    key: String(saved.key || randomId()),
    device: String(saved.device || randomId()),
  }
  if (!saved.key || !saved.device) {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify({ ...auth, grants: saved.grants ?? {} }))
  }
  return auth
}

export function workMemberId(base: string, space: number): string {
  return createHash('sha256').update(loadWorkAuth(base, space).key).digest('hex')
}

export async function workRequest(
  base: string,
  body: Record<string, unknown>,
  space = 1,
): Promise<WorkData> {
  assertWorkBase(base)
  const auth = loadWorkAuth(base, space)
  const res = await fetch(`${base.replace(/\/+$/, '')}/api/work`, {
    method: 'POST',
    signal: AbortSignal.timeout(15000),
    headers: { 'content-type': 'application/json', 'x-workspace-id': String(space) },
    body: JSON.stringify({ ...body, ...auth }),
  })
  const data = (await res.json()) as WorkData
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : `云端请求失败（HTTP ${res.status}）。`)
  }
  return data
}

export async function workList(base: string, space: number): Promise<WorkData> {
  try {
    const data = await workRequest(base, { op: 'list' }, space)
    return {
      me: data.me ?? '',
      projects: data.projects ?? [],
      agents: data.agents ?? [],
      catalog: data.catalog ?? {},
      error: null,
    }
  } catch (err) {
    const message = formatWorkError(err, base)
    return { me: '', projects: [], agents: [], catalog: {}, error: message }
  }
}

function formatWorkError(err: unknown, base: string): string {
  const uri = new URL(base)
  const dest = Number(uri.port || (uri.protocol === 'https:' ? '443' : '80'))
  const cause = err instanceof Error ? (err as Error & { cause?: { code?: string; errno?: number } }).cause : undefined
  if (cause?.code === 'ECONNREFUSED' || (err instanceof Error && /fetch failed|ECONNREFUSED/i.test(err.message))) {
    return `SocketException: 远程计算机拒绝网络连接。 (OS Error: 远程计算机拒绝网络连接。, errno = 1225), address = ${uri.hostname}, port = ${dest}`
  }
  return err instanceof Error ? err.message : String(err)
}
