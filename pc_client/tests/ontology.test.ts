import { afterEach, expect, it, vi } from 'vitest'
import { ontologyContext } from '../src/main/conversation/ontology'
import { readProjectContext } from '../src/main/conversation/ontology_mcp'
vi.mock('../src/main/conversation/ontology_mcp', () => ({ readProjectContext: vi.fn() }))
import { resolveProject } from '../src/main/conversation/environment'
import type { WorkSnapshot } from '../src/shared/models/project'

const base = 'http://127.0.0.1:3780'
const work: WorkSnapshot = {
  me: 'm',
  people: [
    { id: 'm', name: '甲' },
    { id: 'other', name: '乙' },
  ],
  projects: [
    {
      id: 'p',
      title: 'AI for OpenHarmony 001项目',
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
  const result = await ontologyContext(work, 'p', base, 1, '根据需求制定计划')
  expect(result).toMatchObject({
    requirements: [{ text: '可见需求' }],
    verifiedAssignments: [{ plan: '知识库', member: '甲' }],
  })
  expect(JSON.stringify(result)).not.toMatch(/过期内容|乙/)
})
it('does not send prompts or credentials and fails back to project data', async () => {
  const request = vi.fn().mockRejectedValue(new Error('offline'))
  vi.mocked(readProjectContext).mockImplementation(request)
  expect(await ontologyContext(work, 'p', base, 1, '制定计划')).toMatchObject({
    plans: [{ title: '知识库' }],
  })
  expect(JSON.stringify(request.mock.calls)).not.toMatch(/制定计划|authorization/i)
})
it('skips unrelated chats, other workspaces, revoked users and other servers', async () => {
  expect(() => resolveProject(work, 'other', 'p')).toThrow()
  await ontologyContext(work, 'p', base, 1, '你好')
  await ontologyContext(work, 'p', base, 2, '项目风险')
  await ontologyContext({ ...work, me: 'other' }, 'p', base, 1, '本体')
  await ontologyContext(work, 'p', 'https://example.org', 1, '需求')
  expect(readProjectContext).not.toHaveBeenCalled()
})
