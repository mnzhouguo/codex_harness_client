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

it('forwards discovered actions unchanged and rejects execution from the model', async () => {
  const { dynamicOntology, ontologyTool } = await import('../src/main/conversation/ontology_tools')
  expect(ontologyTool.description).not.toMatch(/ApplyProjectPlan|KnowledgeBase|assignee/)
  const ontologyRequest = vi.fn().mockResolvedValue({ previewId:'demo', committed:false, changes:[] })
  const service = { work, ontologyRequest } as any
  const chat = { ownerId:'m', messages:[], environment:{ project:{projectId:'p'} } } as any
  const input = {action:'InspectEquipment',serial:'a'}
  await dynamicOntology(service,chat,{tool:'preview_action',inputJson:JSON.stringify(input)})
  expect(ontologyRequest).toHaveBeenCalledWith(chat,'preview_action',input,undefined)
  expect(chat.messages).toHaveLength(1)
  for (const tool of ['execute_action','verify_action']) {
    await expect(dynamicOntology(service,chat,{tool,inputJson:'{}'})).rejects.toThrow()
  }
  expect(ontologyRequest).toHaveBeenCalledTimes(1)
})
