import { test, expect } from '@playwright/test'
import { AppStore } from '../../src/main/app_store'
import { loadLiveEnv, tempCwd } from './support/codex_test_env'

// Explicit opt-in. Use the live read-only projection as the identity/asset fixture, not a real employee session.
test('001 项目对话能引用本体中的需求原文', async () => {
  test.skip(process.env.ONTOLOGY_LIVE !== '1', 'Requires approved DeepSeek access to local 001 data')
  const env = loadLiveEnv()
  expect(env.state.activeProviderId).toBe('deepseek')
  const response = await fetch('http://127.0.0.1:4318/api/query', {
    method: 'POST',
    body: JSON.stringify({
      revision: (
        await (await fetch('http://127.0.0.1:4318/api/model', { headers: { 'X-Ontology': '1' } })).json()
      ).revision,
      types: ['Project', 'Member', 'Asset'],
    }),
    headers: { 'X-Ontology': '1' },
  })
  const graph = await response.json()
  const member = graph.nodes.find((n: any) => n.kind === 'Member')
  const asset = graph.nodes.find((n: any) => n.title === '应用组原始需求.md')
  const project = {
    id: graph.project,
    title: graph.nodes[0].title,
    members: [member.id],
    assets: [
      {
        id: asset.id,
        name: asset.title,
        version: Number(asset.fields.版本),
        kind: 'file' as const,
        size: 0,
        updatedAt: 1,
      },
    ],
  }
  const state = { me: member.id, projects: [project] }
  const store = new AppStore({ storeRoot: tempCwd('ontology_live_') })
  store.load()
  // Keep this test isolated from persistence of the user's provider settings.
  store.persist = () => {}
  store.settings.load({ ...env.state, codexBinaryPath: env.binary, codexHomePath: env.home })
  store.projects.work = state
  store.projects.currentWork = async () => state
  const chat = store.chats.createConversation(project.id)
  store.workspace.setWorkDirectory(chat, tempCwd('ontology_work_'), true)
  try {
    await store.chats.sendUserMessage(
      '只根据项目本体，引用需求原文第5段，给出一条对应的计划草案。不要调用工具，不要读写文件。',
    )
    const answer = chat.messages
      .filter((m) => m.kind === 'assistantText')
      .map((m) => m.text)
      .join('')
    expect(answer).toContain('团队级公共知识库')
  } finally {
    await store.dispose()
  }
})
