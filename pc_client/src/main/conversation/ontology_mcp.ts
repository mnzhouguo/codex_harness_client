import { readFile } from 'node:fs/promises'
import { config } from '../../core/client_config'
const options = config.ontology
type Bridge = { bridgeUrl: string; keyFile: string }

// A stateless local Streamable HTTP server. Never send a team session, prompt or provider key.
export async function readProjectContext(
  project: string,
  member: string,
  space: number,
  requirements: boolean,
  bridge: Bridge,
) {
  return callOntology('project_context', { project, member, space, requirements }, bridge)
}
export async function callOntology(name: string, args: Record<string, unknown>, bridge: Bridge) {
  if (!bridge.bridgeUrl || !bridge.keyFile) throw Error('请先在「账号与团队」配置独立 MCP 服务')
  const key = (await readFile(bridge.keyFile, 'utf8')).trim()
  if (!/^[0-9a-f]{64}$/.test(key)) throw Error('本体连接未配置')
  const signal = AbortSignal.timeout(name === 'project_context' ? options.contextTimeoutMs : options.requestTimeoutMs)
  const rpc = async (method: string, params: unknown, id?: number) => {
    const res = await fetch(bridge.bridgeUrl + options.mcpRoute, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': options.protocol,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      signal,
      redirect: 'error',
    })
    if (!res.ok) throw Error('本体服务不可用')
    if (id === undefined) return
    const msg = await res.json() as { id: number; jsonrpc: string; error?: unknown; result?: Record<string, any> }
    if (msg.result?.isError && msg.result.structuredContent?.error)
      throw Error(msg.result.structuredContent.error)
    if (msg.id !== id || msg.jsonrpc !== '2.0' || msg.error || msg.result?.isError)
      throw Error('本体查询未通过校验')
    return msg.result
  }
  const init = await rpc(
    'initialize',
    { protocolVersion: options.protocol, capabilities: {}, clientInfo: { name: options.clientName, version: options.clientVersion } },
    1,
  )
  if (init?.protocolVersion !== options.protocol) throw Error('不支持的 MCP 版本')
  await rpc('notifications/initialized', {})
  const response = await rpc('tools/call', { name, arguments: args }, 2)
  if (!response?.structuredContent) throw Error('本体服务未返回结果')
  return response.structuredContent
}
