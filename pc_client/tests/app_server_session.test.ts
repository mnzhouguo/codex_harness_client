import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { JsonRpcClient } from '../src/core/json_rpc_client'
import { AppServerSession } from '../src/main/runtime/app_server_session'
import type { TimelineItem } from '../src/shared/models/message'

function harness(meeting = false, installed = false) {
  const writes: Record<string, unknown>[] = []
  const rpc = new JsonRpcClient(line => writes.push(JSON.parse(line)))
  const session = new AppServerSession(rpc, join(process.cwd(), 'src/assets/prompts/protocol.txt'), meeting,
    installed ? { webSearch: false } : undefined)
  const messages: TimelineItem[] = []
  const push = (...objects: unknown[]) => rpc.push(objects.map(o => JSON.stringify(o)).join('\n') + '\n')
  const start = () => session.runTurn({ threadId: 'A', cwd: 'root', userText: 'test', messages,
    model: 'test', additionalContext: {} })
  const reply = { id: 1, result: { turn: { id: 't' } } }
  const done = (threadId = 'A', id = 't', status = 'completed') =>
    ({ method: 'turn/completed', params: { threadId, turn: { id, status } } })
  return { rpc, writes, session, push, messages, start, reply, done }
}

describe('AppServerSession', () => {
  it('reads only the model for the working directory and falls back to the catalog default', async () => {
    const h = harness(false, true)
    const read = h.session.readDefaultModel('project')
    expect(h.writes[0]).toMatchObject({ method: 'config/read', params: { cwd: 'project', includeLayers: false } })
    h.push({ id: 1, result: { config: { model: 'base', profile: 'work', profiles: { work: { model: 'project-model' } } } } })
    expect(await read).toBe('project-model')
    const fallback = h.session.readDefaultModel('')
    h.push({ id: 2, result: { config: { model: null } } })
    await Promise.resolve()
    h.push({ id: 3, result: { data: [{ model: 'first' }, { isDefault: true, model: 'default' }] } })
    expect(await fallback).toBe('default')
    expect(h.writes.map(r => r.method)).toEqual(['config/read', 'config/read', 'model/list'])
  })

  it('lists distinct visible models across pages and finds the Codex default', async () => {
    const h = harness(false, true)
    const list = h.session.listModels()
    h.push({ id: 1, result: { data: [{ model: 'a' }, { model: 'hidden', hidden: true }], nextCursor: 'more' } })
    await Promise.resolve()
    expect(h.writes[1]).toMatchObject({ method: 'model/list', params: { cursor: 'more' } })
    h.push({ id: 2, result: { data: [{ model: ' a ' }, { model: 'b', isDefault: true }] } })
    expect(await list).toEqual({ models: ['a', 'b'], defaultModel: 'b' })
  })

  it('overrides only the installed thread and restores its current default once on reset', async () => {
    const h = harness(false, true)
    const env = { cwd: 'root', providerId: 'custom', model: 'custom-model', expertSkillRoots: [], knowledgeBaseLabel: '' }
    const start = h.session.bindThread(env, null, 'a')
    h.push({ id: 1, result: { thread: { id: 'A' }, model: 'actual-a' } })
    await start
    expect(h.session.modelFor('A', 'a')).toBe('actual-a')
    expect(h.session.modelFor('A', 'b')).toBe('')
    const run = h.start()
    h.push({ ...h.reply, id: 2 }, h.done())
    await run
    const resume = h.session.bindThread(env, 'A', 'b')
    h.push({ id: 3, result: { model: 'actual-a' } })
    await resume
    expect(h.session.modelFor('A', 'b')).toBe('')
    h.push({ method: 'thread/settings/updated', params: { threadId: 'A', threadSettings: { model: 'b' } } })
    expect(h.session.modelFor('A', 'b')).toBe('b')
    expect(h.session.modelFor('A')).toBe('')
    const reset = h.session.bindThread(env, 'A')
    h.push({ id: 4, result: { config: { model: 'fresh-default' } } })
    await vi.waitFor(() => expect(h.writes).toHaveLength(5))
    h.push({ id: 5, result: { model: 'b' } })
    await reset
    expect(h.session.modelFor('A')).toBe('')
    const failed = h.start()
    h.push({ id: 6, error: { message: 'busy' } })
    await expect(failed).rejects.toThrow('busy')
    const retry = h.session.bindThread(env, 'A')
    h.push({ id: 7, result: { config: { model: 'fresh-default' } } })
    await vi.waitFor(() => expect(h.writes).toHaveLength(8))
    h.push({ id: 8, result: { model: 'b' } })
    await retry
    const restored = h.start()
    h.push({ ...h.reply, id: 9 }, h.done())
    await restored
    const follow = h.session.bindThread(env, 'A')
    h.push({ id: 10, result: { model: 'fresh-default' } })
    await follow
    expect(h.writes).toMatchObject([
      { method: 'thread/start', params: { model: 'a' } },
      { method: 'turn/start', params: { model: 'a' } },
      { method: 'thread/resume', params: { threadId: 'A', model: 'b' } },
      { method: 'config/read', params: { cwd: 'root' } },
      { method: 'thread/resume', params: { threadId: 'A', model: 'fresh-default' } },
      { method: 'turn/start', params: { model: 'fresh-default' } },
      { method: 'config/read', params: { cwd: 'root' } },
      { method: 'thread/resume', params: { threadId: 'A', model: 'fresh-default' } },
      { method: 'turn/start', params: { model: 'fresh-default' } },
      { method: 'thread/resume' },
    ])
    expect(h.writes[9].params).not.toHaveProperty('model')
    for (const request of h.writes) expect(request.params).not.toHaveProperty('modelProvider')
  })

  it('tracks the installed model for the matching thread, turn and resume without overriding it', async () => {
    const h = harness(false, true)
    const env = { cwd: 'root', providerId: 'custom', model: 'custom-model', expertSkillRoots: [], knowledgeBaseLabel: '' }
    const bind = h.session.bindThread(env, null)
    h.push({ id: 1, result: { thread: { id: 'A' }, model: 'actual' } })
    await bind
    expect(h.session.modelFor('A')).toBe('actual')
    expect(h.session.modelFor('B')).toBe('')
    const changed = (threadId: string) => ({
      method: 'thread/settings/updated', params: { threadId, threadSettings: { model: 'updated' } },
    })
    h.push(changed('B'))
    expect(h.session.modelFor('A')).toBe('actual')
    h.push(changed('A'))
    expect(h.session.modelFor('A')).toBe('updated')
    const run = h.start()
    const reroute = (turnId: string, toModel: string) => ({
      method: 'model/rerouted', params: { threadId: 'A', turnId, toModel },
    })
    h.push({ ...h.reply, id: 2 }, reroute('t', 'rerouted'), reroute('old', 'wrong'), h.done())
    await run
    expect(h.session.modelFor('A')).toBe('rerouted')
    const resume = h.session.bindThread(env, 'A')
    h.push({ id: 3, result: { model: 'resumed' } })
    await resume
    expect(h.session.modelFor('A')).toBe('resumed')
    for (const request of h.writes) {
      expect(request.params).not.toHaveProperty('model')
      expect(request.params).not.toHaveProperty('modelProvider')
    }
    expect(env.model).toBe('custom-model')
  })

  it('routes skill calls alongside ontology tools, keeps workspace file access and hides the body from history', async () => {
    const h = harness()
    const load = vi.fn().mockResolvedValueOnce({ name: '上线评审', content: '专属指引' }).mockRejectedValueOnce(Error('已撤权'))
    h.session.skills = { load, instructions: '候选技能', key: 'v1', systemPrompt: '专家工作指令', manual: [], selected: [] }
    h.session.connectors = { key: 'test', names: ['本体'], tools: [{ name: 'mcp_test', description: '', inputSchema: {} }], call: async () => ({}) }
    const binding = h.session.bindThread({
      cwd: 'root', model: 'test', providerId: 'test', expertSkillRoots: [], knowledgeBaseLabel: '',
    }, null)
    expect(h.writes[0]).toMatchObject({ params: {
      developerInstructions: expect.stringContaining('专家工作指令'),
      sandbox: 'workspace-write', dynamicTools: [
        { type: 'namespace', name: 'harmony_project', tools: [{ type: 'function', name: 'mcp_test' }] },
        { type: 'function', name: 'use_project_skill' }],
    } })
    h.push({ id: 1, result: { thread: { id: 'A' } } })
    await binding
    const pending = h.start()
    const request = { method: 'item/tool/call', params: { threadId: 'A', turnId: 't', tool: 'use_project_skill', arguments: { id: 'review' } } }
    h.push({ ...h.reply, id: 2 }, { ...request, id: 88 })
    await vi.waitFor(() => expect(h.writes.at(-1)).toMatchObject({ id: 88, result: { success: true } }))
    expect(JSON.stringify(h.writes.at(-1))).toContain('专属指引')
    h.push({ ...request, id: 89 })
    await vi.waitFor(() => expect(h.writes.at(-1)).toMatchObject({ id: 89, result: { success: false } }))
    expect(h.messages.map(m => m.text)).toEqual(['已加载技能 · 上线评审'])
    h.push(h.done())
    await pending
  })

  it('routes project calls only through the bound namespace on start and resume', async () => {
    for (const thread of [null, 'A']) {
      const h = harness(false, true)
      const call = vi.fn().mockResolvedValue({ actions: {} })
      h.session.connectors = { key: 'v2', names: ['本体'], tools: [{ name: 'mcp_test', description: '', inputSchema: {} }], call }
      const binding = h.session.bindThread({ cwd: 'root', providerId: 'test', model: 'test',
        knowledgeBaseLabel: '', expertSkillRoots: [] }, thread)
      h.push({ id: 1, result: { thread: { id: 'A' } } })
      await binding
      const pending = h.start()
      h.push({ ...h.reply, id: 2 })
      for (const [i, namespace] of [null, 'other', 'harmony_project'].entries()) {
        h.push({ method: 'item/tool/call', id: 20+i, params: { threadId: 'A', turnId: 't',
          namespace, tool: 'mcp_test', arguments: {} } })
        await vi.waitFor(() => expect(h.writes.at(-1)).toMatchObject({ id: 20+i, result: { success: i===2 } }))
      }
      expect(call).toHaveBeenCalledTimes(1)
      h.push(h.done())
      await pending
    }
  })

  it.each([
    ['ask', 'chat', 'on-request', 'user', 'workspace-write', 'workspaceWrite'],
    ['auto', 'chat', 'on-request', 'auto_review', 'workspace-write', 'workspaceWrite'],
    ['full', 'chat', 'never', 'user', 'danger-full-access', 'dangerFullAccess'],
    ['full', 'meeting', 'never', 'user', 'read-only', 'readOnly'],
    ['full', 'ontology', 'never', 'user', 'danger-full-access', 'dangerFullAccess'],
  ] as const)('applies %s permissions consistently for %s', async (mode, context, approvalPolicy, approvalsReviewer, sandbox, type) => {
    const h = harness(context === 'meeting')
    if (context === 'ontology') h.session.connectors = { key: 'test', names: ['本体'], tools: [{ name: 'mcp_test', description: '', inputSchema: {} }], call: async () => ({}) }
    h.session.approvalMode = mode
    const env = { cwd: 'root', providerId: 'test', model: 'test', knowledgeBaseLabel: '', expertSkillRoots: [] }
    for (const [i, method] of ['thread/start', 'thread/resume'].entries()) {
      const pending = h.session.bindThread(env, i ? 'A' : null)
      expect(h.writes[i]).toMatchObject({ method, params: { approvalPolicy, approvalsReviewer, sandbox } })
      h.push({ id: i + 1, result: { thread: { id: 'A' } } })
      await pending
    }
    const response = h.start()
    const sandboxPolicy = type === 'dangerFullAccess' ? { type } : { type, networkAccess: false }
    expect(h.writes[2]).toMatchObject({ method: 'turn/start', params: { approvalPolicy, approvalsReviewer, sandboxPolicy } })
    h.push({ ...h.reply, id: 3 }, h.done())
    await expect(response).resolves.toBe('completed')
  })

  it.each([true, false])('checks enabled expert skills before binding the thread (enabled=%s)', async enabled => {
    const h = harness()
    const cwd = process.cwd()
    const root = join(cwd, 'expert')
    const pending = h.session.bindThread({
      cwd, providerId: 'provider', model: 'model', knowledgeBaseLabel: '',
      expertSkillRoots: [root], expertSystemPrompt: '测试专家',
    }, null)
    expect(h.writes[0]).toMatchObject({ method: 'skills/extraRoots/set', params: { extraRoots: [root] } })
    h.push({ id: 1, result: {} })
    await Promise.resolve()
    expect(h.writes[1]).toMatchObject({ method: 'skills/list', params: { cwds: [cwd], forceReload: true } })
    h.push({ id: 2, result: { data: [{ skills: [{ path: join(root, 'test', 'SKILL.md'), enabled }] }] } })
    if (!enabled) {
      await expect(pending).rejects.toThrow('未发现已启用的专家技能')
      expect(h.writes).toHaveLength(2)
      return
    }
    await Promise.resolve()
    expect(h.writes[2]).toMatchObject({ method: 'thread/start', params: {
      cwd, modelProvider: 'provider', developerInstructions: expect.stringContaining('测试专家'),
      sandbox: 'workspace-write', approvalPolicy: 'on-request',
    } })
    h.push({ id: 3, result: { thread: { id: 'A' } } })
    await expect(pending).resolves.toBe('A')
  })

  it('buffers completion in the same stdout chunk and ignores other threads and turns', async () => {
    const h = harness()
    const response = h.start()
    const delta = (threadId: string) => ({ method: 'item/agentMessage/delta',
      params: { threadId, turnId: 't', itemId: 'm', delta: threadId } })
    h.push(h.reply, h.done('B'), h.done('A', 'stale'), delta('B'), delta('A'), h.done())
    await expect(response).resolves.toBe('completed')
    expect(h.messages).toMatchObject([{ text: 'A', running: false }])
  })

  it('records command duration and failures independently of the answer', async () => {
    const h = harness()
    const pending = h.start()
    const command = (id: string, result: object) => ({ method: 'item/completed',
      params: { threadId: 'A', turnId: 't', item: { id, type: 'commandExecution', command: 'dir', ...result } } })
    h.push(h.reply, command('c1', { durationMs: 1620, exitCode: 0 }),
      command('c2', { durationMs: 90, exitCode: 1 }), command('c3', { status: 'declined' }), h.done())
    await pending
    expect(h.messages).toMatchObject([
      { title: 'dir', elapsedSeconds: 1 },
      { elapsedSeconds: 0, commandStatus: 'failed' },
      { commandStatus: 'declined' },
    ])
    expect(h.messages[0].commandStatus).toBeUndefined()
  })

  it('does not report a stopped command as completed', async () => {
    const h = harness()
    const pending = h.start()
    h.push(h.reply, { method: 'item/started', params: {
      threadId: 'A', turnId: 't', item: { id: 'cmd', type: 'commandExecution', command: 'dir' },
    } }, h.done('A', 't', 'interrupted'))
    await pending
    expect(h.messages[0]).toMatchObject({ running: false, commandStatus: 'interrupted' })
  })

  it('includes time before the first answer token in the completed turn', async () => {
    const h = harness()
    vi.useFakeTimers()
    try {
      const response = h.start()
      vi.advanceTimersByTime(15000)
      h.push(h.reply, { method: 'item/agentMessage/delta',
        params: { threadId: 'A', turnId: 't', itemId: 'm', delta: '完成' } }, h.done())
      await response
      expect(h.messages[0]?.elapsedSeconds).toBe(15)
    } finally {
      vi.useRealTimers()
    }
  })

  it('rejects failed turns and clears a running turn when the transport closes', async () => {
    const h = harness()
    const failed = h.start()
    h.push(h.reply, h.done('A', 't', 'failed'))
    await expect(failed).rejects.toThrow('失败')
    const closed = h.start()
    h.push({ ...h.reply, id: 2 })
    await Promise.resolve()
    h.rpc.close()
    await expect(closed).rejects.toThrow('closed')
  })

  it.each([true, false])('waits for both the turn ID and turn/started before interrupt (early event=%s)', async early => {
    const h = harness()
    const response = h.start()
    const started = { method: 'turn/started', params: { threadId: 'A', turn: { id: 't' } } }
    await h.session.interruptTurn()
    h.push(early ? started : h.reply)
    await Promise.resolve()
    h.push({ ...started, params: { threadId: 'A', turn: { id: 'old' } } })
    expect(h.writes).toHaveLength(1)
    h.push(early ? h.reply : started)
    await Promise.resolve()
    h.push(started)
    await h.session.interruptTurn()
    expect(h.writes).toHaveLength(2)
    expect(h.writes[1]).toMatchObject({ method: 'turn/interrupt', params: { threadId: 'A', turnId: 't' } })
    h.push({ id: 2, result: {} }, h.done('A', 't', 'interrupted'))
    await expect(response).resolves.toBe('interrupted')
  })

  it('matches approvals to a single request and keeps the next prompt pending', async () => {
    const h = harness()
    const response = h.start()
    const ask = (id: number) => ({ id, method: 'item/permissions/requestApproval',
      params: { threadId: 'A', turnId: 't', permissions: { network: { enabled: true } } } })
    h.push(h.reply, ask(10), ask(11))
    await Promise.resolve()
    const token = h.session.pendingPrompt!.requestId
    h.session.submitPromptAnswer(token, { decision: 'accept' })
    expect(h.writes[1]).toMatchObject({ id: 10, result: { permissions: { network: { enabled: true } } } })
    expect(() => h.session.submitPromptAnswer(token, { decision: 'accept' })).toThrow('失效')
    expect(h.session.pendingPrompt?.requestId).not.toBe(token)
    h.push(h.done())
    await response
    expect(h.session.pendingPrompt).toBeNull()
  })
})
