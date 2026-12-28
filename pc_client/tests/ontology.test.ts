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

it('only adds receipts from visible assets and live assignments', async () => {
  vi.mocked(readProjectContext).mockResolvedValue({
    project: 'p',
    space: 1,
    stamp: '2026-12-24',
    members: [{ id: 'm' }],
    requirements: [
      { asset: 'doc', version: 5, text: '可见需求' },
      { asset: 'doc', version: 4, text: '过期内容' },
    ],
    assignments: [
      { plan: 'plan', member: 'm' },
      { plan: 'plan', member: 'other' },
    ],
  })
  const result = await ontologyContext(work, 'p', 1, bridge)
  expect(result).toMatchObject({
    requirements: [{ text: '可见需求' }],
    verifiedAssignments: [{ plan: '知识库', member: '甲' }],
  })
  expect(JSON.stringify(result)).not.toMatch(/过期内容|乙/)
})
it('does not send prompts or credentials and fails back to project data', async () => {
  const request = vi.fn().mockRejectedValue(new Error('offline'))
  vi.mocked(readProjectContext).mockImplementation(request)
  expect(await ontologyContext(work, 'p', 1, bridge)).toMatchObject({
    plans: [{ title: '知识库' }],
  })
  expect(JSON.stringify(request.mock.calls)).not.toMatch(/制定计划|authorization/i)
})
it('does not contact the bridge in native mode, after revocation or for archived projects', async () => {
  expect(() => resolveProject(work, 'other', 'p')).toThrow()
  await ontologyContext(work, 'p', 2)
  await ontologyContext({ ...work, me: 'other' }, 'p', 7, bridge)
  await ontologyContext({ ...work, projects: [{...work.projects![0], phase: 'archived'}] }, 'p', 7, bridge)
  expect(readProjectContext).not.toHaveBeenCalled()
})
