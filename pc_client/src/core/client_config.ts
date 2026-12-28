import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type Template from '../../client.config.json'

// Packaged asset workers can run without Electron's process.resourcesPath.
const root = typeof __dirname !== 'undefined' && /[\\/]app\.asar[\\/]/.test(__dirname)
  ? process.resourcesPath || join(__dirname, '../../..')
  : process.env.PC_CLIENT_CONFIG_DIR || process.cwd()
const path = join(root, 'client.config.json')
export const config: typeof Template = JSON.parse(readFileSync(path, 'utf8'))
try { config.team.baseUrl = serviceUrl(config.team.baseUrl) }
catch { throw Error('请检查 client.config.json 的 team.baseUrl，非本机服务须使用 HTTPS') }
if (typeof config.policy.allowWebSearch !== 'boolean' || new Set(Object.values(config.storage)).size !== 3)
  throw Error('请检查 client.config.json 中的联网策略和状态文件名')
for (const section of [config.team, config.transport, config.ontology]) {
  for (const [key, value] of Object.entries(section)) {
    if (key.endsWith('Ms') && (!Number.isSafeInteger(value) || Number(value) <= 0))
      throw Error('请检查 client.config.json 中的 ' + key)
  }
}

export function serviceUrl(raw: string) {
  let url: URL
  try { url = new URL(raw.trim()) } catch { throw Error('请输入有效的服务地址') }
  if (url.username || url.password || url.search || url.hash) throw Error('服务地址不能包含登录信息、参数或锚点')
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)))
    throw Error('非本机服务需要 HTTPS')
  return url.href.replace(/\/+$/, '')
}
