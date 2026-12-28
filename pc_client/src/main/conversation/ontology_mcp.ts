import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

// A stateless local Streamable HTTP server. Never send a team session, prompt or provider key.
export async function readProjectContext(
  project: string,
  member: string,
  space: number,
  requirements: boolean,
) {
  return callOntology('project_context', { project, member, space, requirements })
}
export async function callOntology(name: string, args: Record<string, unknown>) {
  const key = (await readFile(join(homedir(), '.enterprise-ontology', 'desktop.key'), 'utf8')).trim()
  if (!/^[0-9a-f]{64}$/.test(key)) throw Error('本体连接未配置')
  const signal = AbortSignal.timeout(name === 'project_context' ? 6500 : 16000)
  const rpc = async (method: string, params: unknown, id?: number) => {
    const res = await fetch('http://127.0.0.1:4318/mcp', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': '2025-06-18',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      signal,
      redirect: 'error',
    })
    if (!res.ok) throw Error('本体服务不可用')
    if (id === undefined) return
    const msg = await res.json()
    if (msg.result?.isError && msg.result.structuredContent?.error)
      throw Error(msg.result.structuredContent.error)
    if (msg.id !== id || msg.jsonrpc !== '2.0' || msg.error || msg.result?.isError)
      throw Error('本体查询未通过校验')
    return msg.result
  }
  const init = await rpc(
    'initialize',
    { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'oh-desktop', version: '1.0' } },
    1,
  )
  if (init?.protocolVersion !== '2025-06-18') throw Error('不支持的 MCP 版本')
  await rpc('notifications/initialized', {})
  const response = await rpc('tools/call', { name, arguments: args }, 2)
  return response.structuredContent
}
