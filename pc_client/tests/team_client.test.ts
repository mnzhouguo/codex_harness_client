import { expect, it, vi } from 'vitest'
import { assertWorkBase, TeamClient } from '../src/main/project/team_client'

it.each(['http://127.0.0.1:3781', 'http://192.168.1.20:3780', 'http://team.internal', 'https://team.example'])(
  'accepts the configured team protocol for %s', base => {
    expect(() => assertWorkBase(base)).not.toThrow()
  },
)

it.each(['ftp://team.internal', 'file:///team', 'team.internal:3780', 'http://user:pass@team.internal',
  'https://team.internal?query', 'http://team.internal/#fragment'])('rejects invalid team address %s', base => {
  expect(() => assertWorkBase(base)).toThrow()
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
