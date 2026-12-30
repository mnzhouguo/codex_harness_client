import { afterEach, expect, it, vi } from 'vitest'
import { ontologyContext } from '../src/main/conversation/ontology'
import { readProjectContext } from '../src/main/conversation/ontology_mcp'
vi.mock('../src/main/conversation/ontology_mcp', () => ({ readProjectContext: vi.fn() }))
import { resolveProject } from '../src/main/conversation/environment'
import type { WorkSnapshot } from '../src/shared/models/project'

const bridge = { bridgeUrl: 'https://ontology.example', keyFile: '/test.key' }
const work: WorkSnapshot = {
  me: 'm',
  people: [
    { id: 'm', name: '甲' },
    { id: 'other', name: '乙' },
  ],
  projects: [
    {
      id: 'p',
      title: '验证空间',
      members: ['m'],
      plans: [{ id: 'plan', title: '知识库', stage: 'todo', assignee: 'm' }],
      assets: [{ id: 'doc', name: '原始需求', kind: 'file', version: 5, size: 0, updatedAt: 1 }],
    },
  ],
}
afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

it('uses only scoped context supplied by the server, including unfamiliar domains', async () => {
  const context = { equipment: [{ serial: 'demo' }] }
  vi.mocked(readProjectContext).mockResolvedValue({ project: 'p', space: 1, members: [{ id: 'm' }], context })
  expect(await ontologyContext(work, 'p', 1, bridge)).toMatchObject({ context })
  for (const patch of [{project:'q'}, {space:2}, {members:[]}]) {
    vi.mocked(readProjectContext).mockResolvedValue({ project:'p', space:1, members:[{id:'m'}], context, ...patch })
    expect((await ontologyContext(work, 'p', 1, bridge))?.context).toBeUndefined()
  }
})
it('does not substitute local records when discovery fails', async () => {
  vi.mocked(readProjectContext).mockRejectedValue(new Error('offline'))
  expect(JSON.stringify(await ontologyContext(work,'p',1,bridge))).not.toMatch(/知识库|原始需求/)
})
it('does not contact the bridge in native mode, after revocation or for archived projects', async () => {
  expect(() => resolveProject(work, 'other', 'p')).toThrow()
  await ontologyContext(work, 'p', 2)
  await ontologyContext({ ...work, me: 'other' }, 'p', 7, bridge)
  await ontologyContext({ ...work, projects: [{...work.projects![0], phase: 'archived'}] }, 'p', 7, bridge)
  expect(readProjectContext).not.toHaveBeenCalled()
})

it('discovers tools per connector, keeps previews scoped and refuses unlisted or declined calls', async () => {
  const { prepareConnectors } = await import('../src/main/conversation/connector_tools')
  const w = { me: 'm', agents: [{id: 'e', role: '专家', connectorIds: ['graph', 'other']}],
    projects: [{ id: 'p', title: '项目', members: ['m'], connectors: ['graph'] }],
    catalog: { skills: {}, connectors: { graph: { kind: 'mcp', name: '本体', revision: 5, ready: true, projectContext: true } } } }
  const connectorRequest = vi.fn().mockResolvedValueOnce({ tools: [
    { name: 'preview_action', needsApproval: false, inputSchema: {} },
    { name: 'custom', needsApproval: true, inputSchema: {} },
    { name: 'execute_action', needsApproval: false, inputSchema: {} },
  ] }).mockResolvedValue({ result: { previewId: 'demo', committed: false, changes: [] } })
  const service = { work: w, connectorRequest } as any
  const chat = { ownerId: 'm', messages: [], environment: { project: { projectId: 'p', expertIds: ['e'] } } } as any
  expect(await prepareConnectors(service, chat, w)).toBeUndefined()
  chat.environment.expertEmployeeId = 'e'
  const tools = (await prepareConnectors(service, chat, w))!
  expect(tools.names).toEqual(['本体'])
  expect(tools.tools).toHaveLength(2)
  const ask = vi.fn().mockResolvedValue(false)
  await tools.call(tools.tools[0].name, { action: 'example' }, ask)
  expect(JSON.parse(chat.messages[0].detail)).toMatchObject({ project: 'p', connector: 'graph', revision: 5 })
  await expect(tools.call('execute_action', {}, ask)).rejects.toThrow()
  await expect(tools.call(tools.tools[1].name, {}, ask)).rejects.toThrow('拒绝')
  expect(ask).toHaveBeenCalledTimes(1)
  chat.connectorChoices = { graph: false }
  expect(await prepareConnectors(service, chat, w)).toBeUndefined()
  expect(connectorRequest).toHaveBeenCalledTimes(2)
})
