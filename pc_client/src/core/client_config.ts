import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type Template from '../../client.config.example.json'

// Packaged asset workers can run without Electron's process.resourcesPath.
const root = typeof __dirname !== 'undefined' && /[\\/]app\.asar[\\/]/.test(__dirname)
  ? process.resourcesPath || join(__dirname, '../../..')
  : process.env.PC_CLIENT_CONFIG_DIR || process.cwd()
const path = join(root, 'client.config.json')
export const config: typeof Template & { meeting?: { baseUrl: string } } = JSON.parse(readFileSync(path, 'utf8'))
try { config.team.baseUrl = serviceUrl(config.team.baseUrl, 'team') }
catch { throw Error('请检查 client.config.json 的 team.baseUrl，请填写有效的 HTTP 或 HTTPS 服务地址') }
if (typeof config.policy.allowWebSearch !== 'boolean' || new Set(Object.values(config.storage)).size !== 3)
  throw Error('请检查 client.config.json 中的联网策略和状态文件名')
for (const section of [config.team, config.transport, config.ontology]) {
  for (const [key, value] of Object.entries(section)) {
    if (key.endsWith('Ms') && (!Number.isSafeInteger(value) || Number(value) <= 0))
      throw Error('请检查 client.config.json 中的 ' + key)
  }
}

export function serviceUrl(raw: string, usage: 'team' | 'settings' = 'settings') {
  let url: URL
  try { url = new URL(raw.trim()) } catch { throw Error('请输入有效的服务地址') }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw Error('服务地址只支持 HTTP 或 HTTPS')
  if (url.username || url.password || /[?#]/.test(url.href)) throw Error('服务地址不能包含登录信息、参数或锚点')
  if (usage === 'settings' && url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    throw Error('非本机服务需要 HTTPS')
  return url.href.replace(/\/+$/, '')
}
