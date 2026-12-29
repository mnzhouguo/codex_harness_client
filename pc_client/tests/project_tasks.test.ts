import * as transport from '../src/main/conversation/ontology_mcp'
import { afterEach, expect, it, vi } from 'vitest'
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

const bridge = {bridgeUrl:'http://localhost',keyFile:'example'}
afterEach(()=>vi.restoreAllMocks())
function setup(changes: unknown[] = [change]) {
  const client = new TeamClient('https://team.example')
  const request = vi.spyOn(client,'request').mockResolvedValue({ticket:'signed'})
  const call = vi.spyOn(transport,'callOntology').mockReset()
    .mockResolvedValueOnce({actions:{StoreItem:true},guide:{bindings:{save_task:{action:'StoreItem',collection:'items',kind:'Task'}}}})
    .mockResolvedValueOnce({changes,committed:false,previewId:'scan'})
    .mockResolvedValueOnce({receipt:'scan'})
  return {client, request, call}
}

it('discovers the form action and uses one thread, without direct team writes', async () => {
  const {client,request,call}=setup([{...change,before:null}])
  await saveProjectTask(client,work,{...create,action:'other',experts:['x']},()=>true,bridge)
  expect(call.mock.calls.map(([tool])=>tool)).toEqual(['list_actions','preview_action','execute_action'])
  expect(call.mock.calls[1][1].input).toEqual({action:'StoreItem',items:[{
    title:'核对字段',plan:'b',criteria:'字段完整',days:2,priority:'high',assignee:null,due:null,status:'todo',dependencies:[],
  }]})
  expect(request.mock.calls.every(([body])=>body.op==='ontology_ticket' && body.thread===request.mock.calls[0][0].thread)).toBe(true)
  expect(request.mock.calls[2][0].previewId).toBe('scan')
})

it('moves an existing task at revision zero and stops on stale or unrelated previews', async () => {
  const { client } = setup()
  await expect(saveProjectTask(client, work, update, () => true, bridge)).resolves.toEqual({ id: 't' })
  for (const changes of [[], [change, change], [{ ...change, before: { rev: 1 } }],
    [{ ...change, after: task }], [{ ...change, kind: 'Plan' }], [{ ...change, before: null }],
    [{ ...change, id: 'other', after: { id: 'other', plan: 'b' } }]]) {
    const { client, request } = setup(changes)
    await expect(saveProjectTask(client, work, update, () => true, bridge)).rejects.toThrow('云端数据已变化')
    expect(request).toHaveBeenCalledTimes(2)
  }
})

it('does not execute if the account changes after the preview', async () => {
  const { client, request } = setup()
  await expect(saveProjectTask(client, work, update, () => request.mock.calls.length < 3, bridge)).rejects.toThrow('身份已变化')
  expect(request).toHaveBeenCalledTimes(3)
})

it('rejects invalid changes, workflow steps and unauthorized writes before requesting tickets', async () => {
  const { client, request } = setup()
  for (const patch of [{ status: 'doing' }, { ...update, status: 'done' }, { ...update, rev: 1 }, { id: 'step', rev: 0 },
    { plan: '' }, { plan: 'other' }, { days: 0 }, { priority: 'unknown' }, { criteria: ' ' }, { title: ' ' },
    { assignee: 'other' }, { dependencies: ['step'] }, { ...update, dependencies: ['t'] }]) {
    await expect(saveProjectTask(client, work, { ...create, ...patch }, () => true, bridge)).rejects.toThrow()
  }
  for (const patch of [{ me: 'other' }, { error: 'offline' }, { projects: [{ ...project, canManage: false }] },
    { projects: [{ ...project, phase: 'archived' }] }]) {
    await expect(saveProjectTask(client, { ...work, ...patch }, create, () => true, bridge)).rejects.toThrow()
  }
  expect(request).not.toHaveBeenCalled()
})

it('fails closed when configuration or a binding is missing', async () => {
  const {client,request,call}=setup()
  await expect(saveProjectTask(client,work,update,()=>true,{bridgeUrl:'',keyFile:''})).rejects.toThrow('配置')
  expect(request).not.toHaveBeenCalled()
  call.mockReset().mockResolvedValue({})
  await expect(saveProjectTask(client,work,update,()=>true,bridge)).rejects.toThrow('未提供')
  expect(call).toHaveBeenCalledTimes(1)
  expect(request).toHaveBeenCalledTimes(1)
})
