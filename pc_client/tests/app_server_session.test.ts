import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { JsonRpcClient } from '../src/core/json_rpc_client'
import { AppServerSession } from '../src/main/runtime/app_server_session'
import type { TimelineItem } from '../src/shared/models/message'

function harness(meeting = false) {
  const writes: Record<string, unknown>[] = []
  const rpc = new JsonRpcClient(line => writes.push(JSON.parse(line)))
  const session = new AppServerSession(rpc, join(process.cwd(), 'src/assets/prompts/protocol.txt'), meeting)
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
  it.each([
    ['ask', 'chat', 'on-request', 'user', 'workspace-write', 'workspaceWrite'],
    ['auto', 'chat', 'on-request', 'auto_review', 'workspace-write', 'workspaceWrite'],
    ['full', 'chat', 'never', 'user', 'danger-full-access', 'dangerFullAccess'],
    ['full', 'meeting', 'never', 'user', 'read-only', 'readOnly'],
    ['full', 'ontology', 'never', 'user', 'read-only', 'readOnly'],
  ] as const)('applies %s permissions consistently for %s', async (mode, context, approvalPolicy, approvalsReviewer, sandbox, type) => {
    const h = harness(context === 'meeting')
    if (context === 'ontology') h.session.ontology = async () => ({})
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
