import { writeFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { config } from '../src/core/client_config'
import { AppStore } from '../src/main/app_store'
import { TeamClient } from '../src/main/project/team_client'
import { startTestTeam } from './live/support/team'

const deployment = config.team.baseUrl
let team: Awaited<ReturnType<typeof startTestTeam>>
let root: string
let app: AppStore
let project: string
const save = { op: 'save_plan', title: ' 接口评审 ', stage: 'doing', assignee: 'tester', due: '2027-01-08' }
const current = () => app.projects.work.projects![0]

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'project-plans-'))
  team = await startTestTeam(76)
  config.team.baseUrl = team.base
  app = new AppStore({ storeRoot: root })
  app.load()
  const keyFile = join(root, 'mcp.key')
  writeFileSync(keyFile, team.key)
  app.settings.update({ontology:{bridgeUrl:team.base,keyFile}})
  await app.requestWork({ op: 'login', name: 'tester', password: 'local-test' })
  await app.requestWork({ op: 'create', title: '交付', goal: '完成验收' })
  project = current().id
})

afterEach(async () => {
  vi.restoreAllMocks()
  config.team.baseUrl = deployment
  await app.dispose()
  team.close()
  rmSync(root, { recursive: true, force: true })
})

it('round-trips plan fields via the signed-in team, including revision zero and clearing optional fields', async () => {
  const request = vi.spyOn(TeamClient.prototype, 'request')
  await app.requestWork({ ...save, project, tool: 'untrusted', arbitrary: true })
  expect(team.calls).toEqual(['list_actions','preview_action','execute_action'])
  expect(current().plans![0]).toMatchObject({title:'接口评审',description:''})
  expect(current().plans![0]).not.toHaveProperty('arbitrary')
  const { id, rev } = current().plans![0]
  expect(id).toBeTruthy()
  expect(rev).toBe(0)
  await app.requestWork({ ...save, project, id, rev, stage: 'review', description: '补充说明', assignee: '', due: '' })
  expect(current().plans).toEqual([
    { id, rev: 1, title: '接口评审', description: '补充说明', stage: 'review', assignee: null, due: null },
  ])
  app.persist()
  expect(readFileSync(join(root, config.storage.desktop), 'utf8')).not.toContain('接口评审')
  const remove = { op: 'delete_plan', id, project, rev: 1 }
  await app.requestWork({ ...remove, title: 'ignore' })
  expect(request.mock.calls.some(([body])=>['delete_plan','save_plan','ontology'].includes(String(body.op)))).toBe(false)
  expect(current().plans).toEqual([])
})

it('refreshes rejected writes without overwriting concurrent changes', async () => {
  await app.requestWork({ ...save, project })
  const { id, rev } = current().plans![0]
  const second = new TeamClient(team.base)
  await second.request({ op: 'login', name: 'tester', password: 'local-test' })
  await second.request({ ...save, project, id, rev, title: '其他人的修改' })
  await expect(app.requestWork({ ...save, project, id, rev })).rejects.toThrow('云端数据已变化')
  expect(current().plans![0]).toMatchObject({ title: '其他人的修改', rev: 1 })
  await expect(app.requestWork({ op: 'delete_plan', project, id, rev })).rejects.toThrow('目标计划已变化')
  expect(current().plans).toHaveLength(1)
})

it('blocks invalid, offline, non-manager and archived project writes before sending', async () => {
  const request = vi.spyOn(TeamClient.prototype, 'request')
  for (const patch of [{ title: ' ' }, { title: 'x'.repeat(81) }, { stage: 'paused' }, { description: 'x'.repeat(2001) },
    { due: '明天' }, { assignee: 'other' }, { id: 'task', rev: 0 }, { rev: 0 }, { op: 'delete_plan' }, { project: 'other' }]) {
    await expect(app.requestWork({ ...save, project, ...patch })).rejects.toThrow()
  }
  app.projects.work.error = '离线'
  await expect(app.requestWork({ ...save, project })).rejects.toThrow('刷新')
  app.projects.work.error = null
  current().canManage = false
  await expect(app.requestWork({ ...save, project })).rejects.toThrow('不允许')
  current().canManage = true
  current().phase = 'archived'
  await expect(app.requestWork({ ...save, project })).rejects.toThrow('不允许')
  expect(request).not.toHaveBeenCalled()
})
