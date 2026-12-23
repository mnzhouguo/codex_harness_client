import { expect, it, vi } from 'vitest'
import { assertWorkBase, TeamClient } from '../src/main/project/team_client'

it('rejects non-https remote work platform', () => {
  expect(() => assertWorkBase('http://example.com')).toThrow(/HTTPS/)
})

it('allows local work platform over http', () => {
  expect(() => assertWorkBase('http://127.0.0.1:3781')).not.toThrow()
})

it('requests member scope and excludes space-wide management rights without project membership', async () => {
  const me = 'user'
  const projects = [
    { owner: me },
    { developer: me },
    { tester: me },
    { members: [me] },
    { managers: [me] },
    { canManage: true, owner: 'else', members: [] },
  ]
  const network = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ me, projects }))
  try {
    const client = new TeamClient('http://localhost:3780', 1, 'session')
    const work = await client.request({ op: 'list' })
    expect(JSON.parse(String(network.mock.calls[0][1]?.body))).toEqual({ op: 'list', scope: 'member' })
    expect(work.projects).toEqual(projects.slice(0, 5))
  } finally {
    network.mockRestore()
  }
})
