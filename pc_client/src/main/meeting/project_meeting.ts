import { randomUUID } from 'node:crypto'
import { config, serviceUrl } from '../../core/client_config'
import type { AppStore } from '../app_store'

export async function meetingUrl(store: AppStore, scope: unknown, project: unknown, invite: unknown) {
  if (typeof scope !== 'string' || typeof project !== 'string' || !project) throw Error('项目无效')
  if ((store.projects.work.roomProtocol ?? 0) < 4) throw Error('请升级团队服务后使用视频会议')
  const base = serviceUrl(config.meeting?.baseUrl ?? 'http://127.0.0.1:4380')
  const health = await fetch(base + '/health', { redirect: 'error', signal: AbortSignal.timeout(4000) })
    .then(async r => r.ok && (await r.json() as { ready?: boolean }).ready === true).catch(() => false)
  if (!health) throw Error('无法连接会议服务，请检查会议服务地址或稍后重试')
  const request = (op: string, data: object): Promise<Record<string, unknown>> =>
    store.projects.request({ scope, project, op, ...data })
  let id = invite
  if (typeof invite === 'string') {
    const title = invite.trim()
    if (!title || title.length > 100 || /[\r\n]/.test(title)) throw Error('会议主题需为 1～100 个字符')
    const sent = await request('room_send', { nonce: randomUUID(), body: '【视频会议】' + title, mentions: [] })
    id = sent.id
  }
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) throw Error('会议邀请无效')
  const { ticket, space } = await request('room_meeting', { id })
  if (typeof ticket !== 'string' || typeof space !== 'number') throw Error('未获取会议凭据')
  return base + '/#' + new URLSearchParams({ ticket, space: String(space) })
}
