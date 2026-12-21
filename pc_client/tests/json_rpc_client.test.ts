import { describe, expect, it } from 'vitest'
import { JsonRpcClient } from '../src/core/json_rpc_client'

describe('JsonRpcClient', () => {
  it('request resolves on matching result line without jsonrpc field', async () => {
    const writes: string[] = []
    const client = new JsonRpcClient((line) => writes.push(line))
    const future = client.request('initialize', { clientInfo: { name: 't', version: '1' } })
    expect(writes).toHaveLength(1)
    const sent = JSON.parse(writes[0]) as Record<string, unknown>
    expect(sent.method).toBe('initialize')
    expect(sent.id).toBe(1)
    expect(sent.jsonrpc).toBeUndefined()
    client.push(`${JSON.stringify({ id: 1, result: { ok: true } })}\n`)
    await expect(future).resolves.toEqual({ ok: true })
  })

  it('treats error:null with result as success', async () => {
    const client = new JsonRpcClient(() => {})
    const future = client.request('thread/start', { cwd: '.' })
    client.push(`${JSON.stringify({ id: 1, result: { thread: { id: 't1' } }, error: null })}\n`)
    const result = await future
    expect(result.thread).toEqual({ id: 't1' })
  })

  it('emits notification and server request', async () => {
    const client = new JsonRpcClient(() => {})
    const events: unknown[] = []
    client.onEvent((e) => events.push(e))
    client.push(`${JSON.stringify({ method: 'item/agentMessage/delta', params: { delta: 'hi' } })}\n`)
    client.push(`${JSON.stringify({ id: 9, method: 'item/commandExecution/requestApproval', params: {} })}\n`)
    expect(events).toHaveLength(2)
  })
})
