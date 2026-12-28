import { expect, it, vi } from 'vitest'
import { TeamClient } from '../src/main/project/team_client'
import { saveProjectTask } from '../src/main/project/project_task'
import type { Project, WorkSnapshot } from '../src/shared/models/project'

const task = { id: 't', title: '核对字段', rev: 0, plan: 'a', status: 'todo', assignee: 'me' }
const project: Project = {
  id: 'p', title: '交付', members: ['me'], canManage: true, ontology: { version: '42' },
  plans: [{ id: 'a', title: '接口', stage: 'todo' }, { id: 'b', title: '测试', stage: 'doing' }],
  tasks: [task, { ...task, id: 'step', rev: undefined }],
}
const work: WorkSnapshot = { me: 'me', projects: [project] }
const create = {
  project: 'p', plan: 'b', title: ' 核对字段 ', status: 'todo', days: 2, criteria: ' 字段完整 ', priority: 'high',
}
const update = { ...create, id: 't', rev: 0, status: 'doing' }
const change = { kind: 'Task', id: 't', before: task, after: { id: 't', plan: 'b' } }

function setup(changes: unknown[] = [change]) {
  const client = new TeamClient('https://team.example')
  const request = vi.spyOn(client, 'request')
    .mockResolvedValueOnce({ ticket: 'p1' })
    .mockResolvedValueOnce({ changes, previewId: 'scan' })
    .mockResolvedValueOnce({ ticket: 'p2' })
    .mockResolvedValueOnce({ receipt: 'scan' })
  return { client, request }
}

it('sends one whitelisted task through the signed team session and executes only the bound preview', async () => {
  const { client, request } = setup([{ ...change, before: null }])
  const result = await saveProjectTask(client, work, { ...create, action: 'other', experts: ['x'], tool: 'x' }, () => true)
  const scope = { thread: expect.any(String), project: 'p', tool: 'preview_action' }
  expect(request).toHaveBeenNthCalledWith(1, { op: 'ontology_ticket', ...scope })
  const run = { ...scope, thread: request.mock.calls[0][0].thread, tool: 'execute_action' }
  expect(request).toHaveBeenNthCalledWith(2, {
    op: 'ontology', ...scope, ticket: 'p1', version: '42',
    input: { action: 'ApplyProjectPlan', tasks: [{
      title: '核对字段', plan: 'b', criteria: '字段完整', days: 2, priority: 'high',
      assignee: null, due: null, status: 'todo', dependencies: [],
    }] },
  })
  expect(request).toHaveBeenNthCalledWith(3, { op: 'ontology_ticket', ...run, previewId: 'scan' })
  expect(request).toHaveBeenNthCalledWith(4, {
    op: 'ontology', ...run, ticket: 'p2', version: '42', input: { previewId: 'scan' },
  })
  expect(result).toEqual({ id: 't' })
})

it('moves an existing task at revision zero and stops on stale or unrelated previews', async () => {
  const { client } = setup()
  await expect(saveProjectTask(client, work, update, () => true)).resolves.toEqual({ id: 't' })
  for (const changes of [[], [change, change], [{ ...change, before: { rev: 1 } }],
    [{ ...change, after: task }], [{ ...change, kind: 'Plan' }], [{ ...change, before: null }],
    [{ ...change, id: 'other', after: { id: 'other', plan: 'b' } }]]) {
    const { client, request } = setup(changes)
    await expect(saveProjectTask(client, work, update, () => true)).rejects.toThrow('云端任务已变化')
    expect(request).toHaveBeenCalledTimes(2)
  }
})

it('does not execute if the account changes after the preview', async () => {
  const { client, request } = setup()
  await expect(saveProjectTask(client, work, update, () => request.mock.calls.length < 3)).rejects.toThrow('身份已变化')
  expect(request).toHaveBeenCalledTimes(3)
})

it('rejects invalid changes, workflow steps and unauthorized writes before requesting tickets', async () => {
  const { client, request } = setup()
  for (const patch of [{ status: 'doing' }, { ...update, status: 'done' }, { ...update, rev: 1 }, { id: 'step', rev: 0 },
    { plan: '' }, { plan: 'other' }, { days: 0 }, { priority: 'unknown' }, { criteria: ' ' }, { title: ' ' },
    { assignee: 'other' }, { dependencies: ['step'] }, { ...update, dependencies: ['t'] }]) {
    await expect(saveProjectTask(client, work, { ...create, ...patch }, () => true)).rejects.toThrow()
  }
  for (const patch of [{ me: 'other' }, { error: 'offline' }, { projects: [{ ...project, canManage: false }] },
    { projects: [{ ...project, phase: 'archived' }] }]) {
    await expect(saveProjectTask(client, { ...work, ...patch }, create, () => true)).rejects.toThrow()
  }
  expect(request).not.toHaveBeenCalled()
})
