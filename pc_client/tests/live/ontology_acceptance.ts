// Run only via scripts/ontology-desktop.mjs --acceptance.
// Uses desktop identity and Codex. Only project previews and rollback verification are requested.
import { app, safeStorage } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { SessionService } from '../../src/main/account/session_service'
import { AppStore } from '../../src/main/app_store'
import { config } from '../../src/core/client_config'
import { loadLiveEnv } from './support/codex_test_env'
import { chatConnectors } from '../../src/shared/models/connectors'
import { AppServerSession } from '../../src/main/runtime/app_server_session'
import { RuntimeSupervisor } from '../../src/main/runtime/runtime_supervisor'
import { prepareSkills } from '../../src/main/conversation/skills'
import { homedir } from 'node:os'
import { operation, prepareConnectors } from '../../src/main/conversation/connector_tools'

async function run() {
  const env = loadLiveEnv()
  const base = config.team.baseUrl
  const session = new SessionService(safeStorage).restore(base)
  assert(session, '本机登录不可用')
  const work = await session.client.list()
  const p = work.projects?.find((v) => v.id === process.env.ONTOLOGY_TEST_PROJECT)
  assert(p && work.me === session.work.me, '请通过 ONTOLOGY_TEST_PROJECT 指定有权限的验收项目')
  const root = process.env.ONTOLOGY_ACCEPTANCE_TEMP
  assert(root && existsSync(root), '需要验收临时目录')
  const store = new AppStore({ storeRoot: root, safeStorage })
  try {
    store.load()
    store.persist = () => {}
    store.settings.load({ ...env.state, codexBinaryPath: env.binary, codexHomePath: join(root, 'home') })
    if (process.env.MCP_TEST_PROVIDER) {
      const provider = store.settings.llmProviders.find(p => p.name === process.env.MCP_TEST_PROVIDER)
      assert(provider)
      store.settings.activeProviderId = provider.id
      store.settings.selectedModel = process.env.MCP_TEST_MODEL || provider.defaultModel
    }
    store.settings.cloudWorkspaceId = session.space
    await store.projects.attach(session.client, work, true, false)
    const chat = store.chats.createConversation(p.id)
    store.workspace.setWorkDirectory(chat, root, true)
    const connector = chatConnectors(work, chat).find(c => c.projectContext && c.enabled)
    assert(connector, '项目未授权连接器')
    if (process.env.MCP_SMOKE) {
      const expert = work.agents?.find(e => e.connectorIds?.includes(connector.id) && p.experts?.some(x => x.id === e.id))
      assert(expert, '项目没有已关联专家')
      const { tools } = await store.projects.connectorRequest(chat, connector)
      assert(tools.some(t => t.name === 'query_objects') && !tools.some(t => t.name === 'execute_action'))
      const data = await operation(store.projects, chat, connector, 'query_objects', {})
      console.log('project', p.title, connector.name, expert.role, 'tools', tools.length, 'plans', data.plans.length, 'tasks', data.tasks.length)
      await assert.rejects(operation(store.projects, chat, connector, 'execute_action', {}))
      await assert.rejects(session.client.request({ op: 'project_mcp', project: p.id, thread: chat.id,
        connector: connector.id, revision: connector.revision - 1 }))
      if (data.canManage) {
        const preview = await operation(store.projects, chat, connector, 'preview_action', {
          action: 'SetRule', kind: 'Overdue', enabled: !data.effects.Overdue,
        })
        const check = await operation(store.projects, chat, connector, 'verify_action', { previewId: preview.previewId }, true, preview.previewId)
        assert(check.rolledBack)
        assert.equal(data.digest, (await operation(store.projects, chat, connector, 'query_objects', {})).digest)
        console.log('rollback verified')
      }
      if (process.env.MCP_SMOKE === 'api') return
      for (const withExpert of [false, true]) {
        const turn = store.chats.createConversation(p.id)
        store.workspace.setWorkDirectory(turn, root, true)
        store.chats.update({ conversationId: turn.id, chatEdit: { expert: withExpert ? expert.id : '' } })
        const question = withExpert
          ? '请帮我查一下项目当前实际有几项任务和几个目标计划，给出简短汇总。不要修改项目。'
          : '请查询当前项目最新目标计划和任务总数，保存一份简短摘要到当前目录的 summary.md。不要修改项目数据。'
        if (process.env.MCP_CLI) {
          const supervisor = new RuntimeSupervisor()
          try {
            const rpc = await supervisor.start({ codexBinary: process.env.MCP_CLI, codexHome: process.env.CODEX_HOME || join(homedir(), '.codex') })
            const modelSession = new AppServerSession(rpc, join(process.cwd(), 'src/assets/prompts/protocol.txt'))
            await modelSession.initialize()
            modelSession.connectors = await prepareConnectors(store.projects, turn, work)
            modelSession.skills = await prepareSkills(store.projects, undefined, turn, work, question)
            const model = process.env.MCP_TEST_MODEL!
            const threadId = await modelSession.bindThread({ ...turn.environment, cwd: root, providerId: 'openai', model }, null)
            modelSession.onChanged = () => {
              if (modelSession.pendingPrompt) modelSession.submitPromptAnswer(modelSession.pendingPrompt.requestId, {decision:'decline'})
            }
            await modelSession.runTurn({ threadId, cwd: root, userText: question, model, messages: turn.messages, additionalContext: {} })
          } finally {
            await supervisor.stop()
          }
        } else await store.chats.sendUserMessage(question)
        const calls = turn.messages.filter(m => m.text.startsWith('已调用连接器')).map(m => m.text)
        const answer = turn.messages.some(m => m.kind === 'assistantText')
        console.log(withExpert ? 'expert' : 'independent', calls, 'answer', answer, 'file', existsSync(join(root, 'summary.md')))
        if (!answer || !calls.length) console.log('diagnostic', turn.messages.map(m=>m.kind), turn.messages.filter(m=>m.kind==='status').at(-1)?.text.slice(0,130))
        assert(answer && calls.some(x => x.endsWith('query_objects')))
        if (!withExpert) assert(existsSync(join(root, 'summary.md')))
      }
      return
    }
    const call = (tool: string, input: Record<string, unknown> = {}) =>
      operation(store.projects, chat, connector, tool, input)
    for (const tool of ['search_ontology', 'describe_type', 'list_actions', 'get_events', 'traverse_links'])
      assert(await call(tool))
    const info = await call('query_objects')
    const kb = await call('query_objects', { type: 'KnowledgeBase' })
    console.log(
      'scope',
      info.canManage,
      info.plans.length,
      info.tasks.length,
      info.experts.length,
      info.candidates?.length,
      kb.scope,
      kb.bases.length,
    )
    const ready = info.events.filter((event: { state: string }) => event.state === 'ready')
    if (ready.length) {
      const complete = await call('preview_action', { action: 'CompleteEvent', id: ready[0].id })
      const checked = await operation(
        store.projects,
        chat, connector,
        'verify_action',
        { previewId: complete.previewId },
        true, complete.previewId,
      )
      assert(checked.rolledBack)
      assert.equal((await call('query_objects')).digest, info.digest)
    }
    const verify = async (previewId: string) =>
      operation(store.projects, chat, connector, 'verify_action', { previewId }, true, previewId)
    const rule = await call('preview_action', {
      action: 'SetRule',
      kind: 'Overdue',
      enabled: !info.effects.Overdue,
    })
    assert((await verify(rule.previewId)).rolledBack)
    await assert.rejects(operation(store.projects, chat, connector, 'execute_action', { previewId: rule.previewId }))
    const engine = await call('execute_function', { name: 'match', text: '项目管理验收' })
    console.log('match', engine.candidates.length, engine.requiresGrant.length)
    await store.chats.sendUserMessage(
      '项目本体验收。必须仅用当前项目连接器，先 query_objects 查询项目和 candidates，再 preview_action 实际预览。保留现有全部计划和上线任务，禁止修改现有任务，新增项目级知识库功能构建计划，关联原始需求第6段。已有的“团队空间知识库功能构建”计划下新增任务 A 团队库开发3天，B 团队库验收2天；新计划下任务 C 项目库开发3天，D 归档联验2天。A、B责任人童石。B与C必须同时依赖A，D同时依赖B和C，dependencies 填完整对应标题。若可见项目管理专家候选，顶层 grantExpert 填该专家ID，B的experts关联它。只预览，不操作文件，不执行，简要报告关键路径。',
    )
    const card = chat.messages
      .filter(
        (m) => m.kind === 'status' && m.text.startsWith('本体预览 ') && m.text.indexOf(rule.previewId) < 0,
      )
      .at(-1)
    if (!card) {
      console.log(
        'turn',
        chat.messages.map((x) => x.kind),
        chat.messages.at(-1)?.text.slice(-135),
      )
      throw Error('未生成预览')
    }
    const { after, input } = JSON.parse(card.detail!)
    assert.equal(input.plans.length, 1)
    assert.equal(input.tasks.length, 4)
    assert(input.tasks.every((t: { id?: string }) => !t.id))
    assert.equal(input.plans[0].requirements[0].paragraph, 6)
    console.log('schedule', after.minimumDays, 'tools only', !chat.messages.some((m) => m.kind === 'command'))
    assert(!chat.messages.some((m) => m.kind === 'command'))
    assert.equal(after.minimumDays, 8)
    assert.equal(after.windows.length, info.tasks.length + 4)
    await store.chats.sendUserMessage('验证回滚 ' + card.text.slice(5, 41))
    const receipt = JSON.parse(chat.messages.at(-1)!.text.replace(/^事务验证回执 /, ''))
    assert(receipt.verified && receipt.rolledBack)
    const s = receipt.simulation
    console.log('worker', s.worker.ready, 'repeat', s.replay.ready)
    assert.equal(s.recovered, 5)
    assert.deepEqual(s.worker, { ready: 5, errors: 0 })
    assert.deepEqual(s.replay, { ready: 0, errors: 0 })
    assert(
      s.verifiedProjectView &&
        s.expertGrantVerified &&
        s.audit &&
        s.suggestions === info.suggestions.length + 5,
    )
    console.log(
      'view',
      s.verifiedProjectView,
      'rollback',
      receipt.rolledBack,
      'plans',
      s.plans,
      'tasks',
      s.tasks,
      'expert',
      s.expertGrantVerified,
      'events',
      s.events.length,
      'suggestions',
      s.suggestions,
      'audit',
      s.audit,
    )
    assert.equal(info.digest, (await call('query_objects')).digest)
    const other = store.chats.createConversation(p.id)
    assert.notEqual(other.id, chat.id)
    const id = card.text.slice(5, 41)
    await assert.rejects(operation(store.projects, other, connector, 'verify_action', { previewId: id }, true, id))
    const reread = await operation(store.projects, other, connector, 'query_objects', {})
    assert.equal(reread.digest, info.digest)
    assert.deepEqual(reread.tasks, info.tasks)
    assert.deepEqual(reread.plans, info.plans)
    assert.equal(s.tasks, info.tasks.length + 4)
    assert.equal(s.plans, info.plans.length + 1)
    assert.equal(s.events.length, 5)
    console.log(
      'persistent receipts',
      reread.audit.length,
      'ready events',
      reread.events.filter((e: { state: string }) => e.state === 'ready').length,
    )
    console.log('cross-thread denied, rollback digest restored')
  } finally {
    await store.dispose()
  }
}
app
  .whenReady()
  .then(run)
  .then(
    () => app.exit(0),
    (e) => {
      console.error(e.message?.slice(0, 140))
      app.exit(1)
    },
  )
