// Electron smoke test with the real Codex binary and a loopback-only Responses fixture.
import { app, safeStorage } from 'electron'
import { SessionService } from '../../src/main/account/session_service'
import { resolveProject } from '../../src/main/conversation/environment'
import { ontologyContext } from '../../src/main/conversation/ontology'

import { AppStore } from '../../src/main/app_store'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

async function run() {
  const base = 'http://127.0.0.1:3780'
  const session = new SessionService(safeStorage).restore(base)
  if (!session || session.space !== 1) return 'no local session'
  const work = await session.client.list()
  if (!work.me || work.me !== session.work.me) return 'identity mismatch'
  const p = work.projects?.find((x) => x.title === 'AI for OpenHarmony 001项目')
  if (!p) return 'project unavailable'
  const { context } = resolveProject(work, work.me, p.id)
  const result = await ontologyContext(
    work,
    context.projectId,
    base,
    session.space,
    '项目提前3天交付有什么风险？结合需求梳理计划。',
  )
  if (!result || !('verifiedPlans' in result) || !result.verifiedPlans?.length) return 'plan unverified'
  const root = mkdtempSync(join(tmpdir(), 'ontology-desktop-'))
  const store = new AppStore({ storeRoot: root })
  let received = false
  const reply = '本机测试已核对计划和责任人'
  const server = createServer(async (req, res) => {
    let input = ''
    req.setEncoding('utf8')
    for await (const chunk of req) input += chunk
    received ||= [
      result.helixVersion,
      'verifiedPlans',
      'verifiedAssignments',
      result.requirements[0]?.text.slice(0, 12),
    ].every((v) => v && input.includes(v))
    const item = {
      type: 'message',
      phase: 'final_answer',
      role: 'assistant',
      id: 'msg_1',
      status: 'completed',
      content: [{ type: 'output_text', text: reply, annotations: [] }],
    }
    const response = { id: 'resp_1', object: 'response', status: 'completed', output: [item] }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' })
    for (const event of [
      { type: 'response.created', response: { ...response, status: 'in_progress', output: [] } },
      {
        type: 'response.output_item.added',
        output_index: 0,
        item: { ...item, status: 'in_progress', content: [] },
      },
      {
        type: 'response.output_text.delta',
        item_id: item.id,
        output_index: 0,
        content_index: 0,
        delta: reply,
      },
      { type: 'response.output_item.done', output_index: 0, item },
      { type: 'response.completed', response },
    ])
      res.write('event: ' + event.type + '\ndata: ' + JSON.stringify(event) + '\n\n')
    res.end()
  })
  try {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const addr = server.address()
    if (!addr || typeof addr === 'string') throw Error()
    store.load()
    store.persist = () => {}
    store.settings.codexHomePath = join(root, 'home')
    const provider = store.settings.llmProviders[0]
    provider.baseUrl = 'http://127.0.0.1:' + addr.port + '/v1'
    provider.apiKey = 'local-test'
    store.settings.activeProviderId = provider.id
    store.settings.llmProviders = [provider]
    store.projects.work = work
    // Use authenticated list only, without starting the desktop asset sync worker.
    store.projects.currentWork = () => session.client.list()
    const chat = store.chats.createConversation(p.id)
    store.workspace.setWorkDirectory(chat, root, true)
    await store.chats.sendUserMessage('项目提前3天交付有什么风险？结合需求梳理计划。')
    const answered = chat.messages.some((m) => m.kind === 'assistantText' && m.text.includes(reply))

    return JSON.stringify({
      ok: received && answered,
      received,
      answered,
      plans: result.verifiedPlans.length,
      assignments: result.verifiedAssignments.length,
      requirements: result.requirements.length,
      revision: result.mappingVersion,
    })
  } finally {
    await store.dispose()
    server.closeAllConnections()
    server.close()
    rmSync(root, { recursive: true, force: true, maxRetries: 15, retryDelay: 200 })
  }
}
app.whenReady().then(async () => {
  const result = await run().catch((e) => 'desktop error ' + (e.code || e.name))
  console.log(result)
  app.exit(result.startsWith('{"ok":true') ? 0 : 1)
})
