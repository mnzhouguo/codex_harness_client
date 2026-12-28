import { desktopConnection } from './live/support/desktop_settings'
import { testProviders } from './fixtures/providers'
import { config } from '../src/core/client_config'
import { projectKey } from '../src/main/workspace/local_project'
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
  '独立 MCP 项目发消息时在模型请求中携带实时映射凭据',
  async () => {
    const { base, bridge } = desktopConnection()
    const space = Number(process.env.ONTOLOGY_TEST_SPACE)
    expect(space).toBeGreaterThan(0)
    const id = process.env.ONTOLOGY_TEST_PROJECT
    const me = process.env.ONTOLOGY_TEST_MEMBER
    if (!id || !me) throw Error('请指定本体服务已授权的验收项目和成员')
    const data = await readProjectContext(id, me, space, true, bridge)
    expect(data.project === id && data.space === space).toBe(true)
    const project = {
      id, title: '项目验收', members: [me], plans: data.plans,
      assets: data.requirements.map((r: { asset: string; version: number }) => ({
        id: r.asset, version: r.version, name: '资料', kind: 'file', size: 0, updatedAt: 1,
      })),
    }
    const state = { me, projects: [project] }
    const invalid = '00000000-0000-0000-0000-000000000000'
    expect((await fetch(bridge.bridgeUrl + config.ontology.mcpRoute, { method: 'POST' })).status).toBe(403)
    await expect(readProjectContext(invalid, state.me, space, false, bridge)).rejects.toThrow()
    await expect(readProjectContext(id, invalid, space, false, bridge)).rejects.toThrow()
    await expect(readProjectContext(id, state.me, space + 1, false, bridge)).rejects.toThrow()
    const live = await readProjectContext(id, state.me, space, false, bridge)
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
      store.settings.cloudBaseUrl = base
      store.settings.update({ provider: { ...testProviders()[0], id: '', apiKey: 'test-only' }, ontology: bridge })
      store.settings.cloudWorkspaceId = space
      store.workspace.local.update(projectKey(store.settings.cloudBaseUrl, space, state.me, project.id), {op:'ontology',mode:'bridge'})
      store.projects.work = state
      store.projects.currentWork = async () => state
      const chat = store.chats.createConversation(project.id)
      store.workspace.setWorkDirectory(chat, root, true)
      await store.chats.sendUserMessage('当前项目提前3天交付有什么风险？结合需求给出计划草案。')
      for (const marker of [data.helixVersion, 'verifiedPlans', live.plans[0].stage, 'requirementsStatus', 'turn/start'])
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
