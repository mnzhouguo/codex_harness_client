import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { AppStore } from '../src/main/app_store'
import { JsonRpcClient } from '../src/core/json_rpc_client'
import { RuntimeSupervisor } from '../src/main/runtime/runtime_supervisor'
import { readProjectContext } from '../src/main/conversation/ontology_mcp'

// Real Helix, live DB and desktop MCP. Simulate the signed-in project list and Codex transport only.
it.skipIf(process.env.ONTOLOGY_MCP_LIVE !== '1')(
  '001 项目发消息时在模型请求中携带实时映射凭据',
  async () => {
    const url = 'http://127.0.0.1:4318/api/live'
    const headers = { 'X-Ontology': '1' }
    const s = await (await fetch(url, { headers })).json()
    expect(s.published).toBe(true)
    const g = await (
      await fetch(url + '/graph', {
        method: 'POST',
        headers,
        body: JSON.stringify({ hash: s.map.hash, domain: '交付' }),
      })
    ).json()
    const rows = (kind: string) => g.nodes.filter((n: any) => n.kind === kind).map((n: any) => n.fields)
    const members = rows('Employee').map((r: any) => r.id)
    const project = {
      id: g.project,
      title: rows('Project')[0].title,
      members,
      plans: rows('Plan'),
      assets: rows('ProjectAsset').map((r: any) => ({
        ...r,
        name: r.asset_name,
        version: Number(r.version),
      })),
    }
    expect(project.title).toBe('AI for OpenHarmony 001项目')
    const state = { me: members[0], projects: [project] }
    const invalid = '00000000-0000-0000-0000-000000000000'
    expect((await fetch('http://127.0.0.1:4318/mcp', { method: 'POST' })).status).toBe(403)
    await expect(readProjectContext(invalid, state.me, 1, false)).rejects.toThrow()
    await expect(readProjectContext(g.project, invalid, 1, false)).rejects.toThrow()
    await expect(readProjectContext(g.project, state.me, 2, false)).rejects.toThrow()
    const live = await readProjectContext(g.project, state.me, 1, false)
    expect(live.plans.length).toBeGreaterThan(0)
    expect(live.requirements).toHaveLength(0)
    const root = mkdtempSync(join(tmpdir(), 'ontology-turn-'))
    const store = new AppStore({ storeRoot: root })
    let payload = ''
    const push = (msg: unknown) => rpc.push(JSON.stringify(msg) + '\n')
    const rpc = new JsonRpcClient((line) => {
      const { method, id } = JSON.parse(line)
      if (!method || !id) return
      payload += line
      push({ id, result: { thread: { id: 'thread-A' }, turn: { id: 'turn-A' } } })
      if (method === 'turn/start')
        setTimeout(
          () =>
            push({
              method: 'turn/completed',
              params: { threadId: 'thread-A', turn: { id: 'turn-A', status: 'completed' } },
            }),
          10,
        )
    })
    const start = vi.spyOn(RuntimeSupervisor.prototype, 'start').mockResolvedValue(rpc)
    try {
      store.load()
      store.persist = () => {}
      store.settings.codexBinaryPath = 'fake'
      store.settings.codexHomePath = root
      store.settings.llmProviders[0].apiKey = 'test-only'
      store.projects.work = state
      store.projects.currentWork = async () => state
      const chat = store.chats.createConversation(project.id)
      store.workspace.setWorkDirectory(chat, root, true)
      await store.chats.sendUserMessage('001项目提前3天交付有什么风险？结合需求给出计划草案。')
      for (const marker of [s.map.id, 'verifiedPlans', live.plans[0].stage, '团队级公共知识库', 'turn/start'])
        expect(payload.includes(marker), marker).toBe(true)
      expect(payload.includes('desktop.key')).toBe(false)
    } finally {
      start.mockRestore()
      await store.dispose()
      rmSync(root, { recursive: true, force: true })
    }
  },
  30000,
)
