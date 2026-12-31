/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { DialogHost } from '../src/renderer/src/components/AppDialog'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ProjectAlert, TaskAlertSync } from '../src/renderer/src/components/work/ProjectAlert'
import { adjustRefs, outgoingText } from '../src/renderer/src/components/work/RoomReferences'
import { useInbox } from '../src/renderer/src/components/work/room'
import { WorkProjectWorkspace } from '../src/renderer/src/components/work/WorkProjectWorkspace'
import { WorkProjectsHome } from '../src/renderer/src/components/work/WorkProjectsHome'
import { DocumentOutline, pageList } from '../src/renderer/src/components/preview/DocumentOutline'
import AssetMarkdown from '../src/renderer/src/components/work/AssetMarkdown'
import { useAppStore } from '../src/renderer/src/stores/app_store'

import type { Project } from '../src/shared/models/project'

const project: Project = {
  id: 'pc',
  title: '项目周报',
  owner: 'b',
  developer: 'a',
  tester: 'b',
  members: ['a', 'b'],
  phase: 'ready',
  events: [{ op: 'create', actor: 'b', rev: 0, created: 1760000000000, detail: {} }],
  criteria: ['周报可导出'],
  connectors: [],
  experts: [],
  plans: [
    { id: '1', stage: 'doing', title: '导出周报' },
    { id: '2', stage: 'done', title: '汇总任务' },
  ],
  tasks: [
    { id: 'mine', status: 'ready', title: '生成周报', assignee: 'a' },
    { id: 'other', status: 'waiting', title: '测试', assignee: 'b' },
  ],
  assets: [
    { id: 'v1', name: '纪要', kind: 'file', size: 0, mime: 'text/markdown', updatedAt: 1760000000000 },
    { id: 'v2', name: '纪要', kind: 'file', size: 0, mime: 'text/markdown', updatedAt: 1760003600000 },
  ],
}

function open(path: string, projects = [project], canCreate = false) {
  useAppStore.setState({ work: { me: 'a', account: { name: 'A', canCreate, admin: false }, projects } })
  vi.stubGlobal('api', {
    workList: vi.fn(),
    workRequest: vi.fn().mockResolvedValue({ version: 1, data: '' }),
    createConversation: vi.fn().mockRejectedValue(new Error('离线')),
  })
  render(
    <MemoryRouter initialEntries={[path]}>
      <DialogHost />
      <Routes>
        <Route path="/projects" element={<WorkProjectsHome />} />
        <Route path="/projects/:id" element={<WorkProjectWorkspace />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAppStore.setState({ work: useAppStore.getInitialState().work, conversations:[], runStates:{} })
})

it('combines unread messages with newly assigned tasks and clears them independently', () => {
  open('/projects/pc')
  const alerts = () => render(<><TaskAlertSync /><ProjectAlert /></>)
  const badge = () => document.querySelector('.project-alert')?.textContent
  const sync = (tasks: Project['tasks'], me = 'a') => act(() => {
    useAppStore.setState({ work: { me, projects: [{ ...project, tasks }] } })
  })
  const view = alerts()
  expect(badge()).toBeUndefined()
  const assigned = { ...project.tasks![1], assignee: 'a', rev: 1, status: 'todo' }
  const tasks = [project.tasks![0], assigned]
  sync(tasks)
  expect(badge()).toBe('1')
  act(() => useInbox.setState({ rooms: [{ project: 'pc', unread: 2, seen: 0, mention: 0, muted: 0, latest: 2, firstId: 1 }] }))
  expect(badge()).toBe('3')
  act(() => useInbox.setState({ rooms: [] }))
  expect(badge()).toBe('1')
  sync(undefined)
  sync(tasks)
  expect(badge()).toBe('1')
  fireEvent.click(screen.getByRole('button', { name: /^任务/ }))
  fireEvent.click(screen.getByTitle('测试'))
  expect(badge()).toBeUndefined()
  view.unmount()
  alerts()
  sync([tasks[0], { ...assigned, rev: 2 }])
  expect(badge()).toBeUndefined()
  sync(project.tasks)
  sync(tasks)
  expect(badge()).toBe('1')
  sync(tasks, 'b')
  expect(badge()).toBeUndefined()
  sync(tasks)
  expect(badge()).toBe('1')
  sync([tasks[0], { ...assigned, status: 'done' }])
  expect(badge()).toBeUndefined()
})

it('creates a project using only its name and goal and opens the draft for discussion', async () => {
  open('/projects', [{ ...project, phase: 'draft', tasks: [], plans: [] }], true)
  vi.mocked(window.api.workRequest).mockResolvedValueOnce({ id: project.id })
  fireEvent.click(screen.getByRole('button', { name: '新建项目' }))
  fireEvent.change(screen.getByLabelText('项目名称'), { target: { value: '项目周报' } })
  fireEvent.change(screen.getByLabelText('项目目标'), { target: { value: '汇总进展' } })
  fireEvent.click(screen.getByRole('button', { name: '创建项目' }))
  expect(window.api.workRequest).toHaveBeenCalledWith({ op: 'create', title: '项目周报', goal: '汇总进展' })
  const start = await screen.findByRole('button', { name: '发起项目对话' }, { timeout: 5000 })
  fireEvent.click(start)
  expect(window.api.createConversation).toHaveBeenCalledWith('pc', undefined)
  expect((await screen.findByRole('alert')).textContent).toBe('离线')
})

it('shows local settings even when the new project has not arrived through state events', async () => {
  open('/projects', [], true)
  vi.mocked(window.api.workRequest).mockResolvedValueOnce({ id: project.id })
  const state = useAppStore.getState()
  window.api.getState = vi.fn().mockResolvedValue({ ...state, work: { ...state.work, projects: [project] } })
  fireEvent.click(screen.getByRole('button', { name: '新建项目' }))
  fireEvent.change(screen.getByLabelText('项目名称'), { target: { value: '本地项目' } })
  fireEvent.change(screen.getByLabelText('项目目标'), { target: { value: '设置目录' } })
  fireEvent.click(screen.getByRole('button', { name: '创建项目' }))
  expect(await screen.findByRole('button', { name: '项目工作空间' }, { timeout: 5000 })).toBeTruthy()
})

it('shows the new plan label without rewriting a saved title', () => {
  open('/projects/pc', [{ ...project, plans: [{ id: '1', stage: 'doing', title: '原有计划书' }] }])
  fireEvent.click(screen.getByRole('button', { name: '查看目标计划' }))
  expect(within(screen.getByRole('region', { name: '目标计划' })).getByText('原有计划书')).toBeTruthy()
})

it('keeps project access and plan progress consistent from directory to board', () => {
  open('/projects')
  expect(screen.getByRole('button', { name: '新建项目' }).hasAttribute('disabled')).toBe(true)
  fireEvent.click(screen.getByText('1 / 2'))
  expect(Array.from(document.querySelectorAll('.project-tabs button span'), (el) => el.textContent)).toEqual([
    '沟通',
    '动态',
    '目标计划',
    '任务',
    '资产',
  ])
  expect(screen.getByText('创建项目')).toBeTruthy()
  expect(screen.getByText('已完成 1 / 2')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '查看目标计划' }))
  expect(screen.getByText('导出周报').closest('section')?.dataset.stage).toBe('doing')
  expect(screen.getByText('汇总任务').closest('section')?.dataset.stage).toBe('done')
  expect(screen.queryByRole('complementary')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '项目配置' }))
  expect(screen.getByRole('complementary')).toBeTruthy()
})

it('opens the project room without changing the default tab and keeps the draft separate from AI', async () => {
  open('/projects/pc')
  const room = screen.getByRole('button', { name: '沟通' })
  expect(screen.getByText('动态').closest('button')?.getAttribute('aria-current')).toBe('page')
  vi.mocked(window.api.workRequest).mockResolvedValue({items:[],cursor:0,seen:0,more:false})
  act(() => useAppStore.setState(s => ({work:{...s.work,roomProtocol:1}})))
  fireEvent.click(room)
  await screen.findByText('还没有消息，和项目成员打个招呼吧')
  fireEvent.change(screen.getByLabelText('项目消息输入框'),{target:{value:'团队讨论'}})
  fireEvent.click(screen.getByText('动态'))
  fireEvent.click(room)
  await screen.findByText('还没有消息，和项目成员打个招呼吧')
  expect((screen.getByLabelText('项目消息输入框') as HTMLTextAreaElement).value).toBe('团队讨论')
  await act(async () => { fireEvent.click(screen.getByRole('button',{name:'发送'})) })
  expect(window.api.workRequest).toHaveBeenCalledWith(expect.objectContaining({op:'room_send',project:'pc',body:'团队讨论'}))
  expect(window.api.createConversation).not.toHaveBeenCalled()
})

it('offers quick meetings on protocol 4 and keeps the draft when cancelled', async () => {
  open('/projects/pc')
  vi.mocked(window.api.workRequest).mockResolvedValue({ items: [], cursor: 0, seen: 0, more: false })
  act(() => useAppStore.setState(s => ({ work: { ...s.work, roomProtocol: 3 } })))
  fireEvent.click(screen.getByText('沟通'))
  await screen.findByText('还没有消息，和项目成员打个招呼吧')
  expect(screen.queryByRole('button', { name: '快速会议' })).toBeNull()
  act(() => useAppStore.setState(s => ({ work: { ...s.work, roomProtocol: 4 } })))
  const input = screen.getByLabelText('项目消息输入框') as HTMLTextAreaElement
  fireEvent.change(input, { target: { value: '未发出的消息' } })
  fireEvent.click(screen.getByRole('button', { name: '快速会议' }))
  expect(screen.getByRole('textbox', { name: '快速会议' })).toBeTruthy()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: '取消' })) })
  expect(input.value).toBe('未发出的消息')
})

it('filters mentions and replaces only the typed token at the caret', async () => {
  open('/projects/pc', [{ ...project, members: ['a', 'b', 'c'] }])
  vi.mocked(window.api.workRequest).mockResolvedValue({ items: [], cursor: 0, seen: 0, more: false })
  const people = [{ id: 'a', name: '自己' }, { id: 'b', name: '张三' }, { id: 'c', name: '李四' }]
  act(() => useAppStore.setState(s => ({ work: { ...s.work, roomProtocol: 1, people } })))
  fireEvent.click(screen.getByText('沟通'))
  await screen.findByText('还没有消息，和项目成员打个招呼吧')
  const input = screen.getByLabelText('项目消息输入框') as HTMLTextAreaElement
  fireEvent.change(input, { target: { value: '请@确认', selectionStart: 2, selectionEnd: 2 } })
  expect(screen.getAllByRole('option').map(el => el.title)).toEqual(['张三', '李四'])
  fireEvent.keyDown(input, { key: 'ArrowDown' })
  expect(screen.getByRole('option', { selected: true }).title).toBe('李四')
  fireEvent.change(input, { target: { value: '请@李确认', selectionStart: 3, selectionEnd: 3 } })
  expect(screen.getAllByRole('option')).toHaveLength(1)
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(input.value).toBe('请@李四 确认')
  expect(screen.queryByRole('listbox')).toBeNull()
  fireEvent.change(input, { target: { value: '@' } })
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(screen.queryByRole('listbox')).toBeNull()
  fireEvent.change(input, { target: { value: '' } })
})

it('selects everyone separately from a same-named person and sends a structured group mention', async () => {
  open('/projects/pc')
  vi.mocked(window.api.workRequest).mockResolvedValue({ items: [], cursor: 0, seen: 0, more: false })
  const people = [{ id: 'a', name: '自己' }, { id: 'b', name: '所有人' }]
  act(() => useAppStore.setState(s => ({ work: { ...s.work, roomProtocol: 3, people } })))
  fireEvent.click(screen.getByText('沟通'))
  await screen.findByText('还没有消息，和项目成员打个招呼吧')
  const input = screen.getByLabelText('项目消息输入框') as HTMLTextAreaElement
  fireEvent.change(input, { target: { value: '@' } })
  fireEvent.change(input, { target: { value: '@所有人' } })
  expect(screen.getAllByRole('option')).toHaveLength(2)
  fireEvent.click(screen.getByRole('option', { name: /所有人 All/ }))
  expect(input.value).toBe('@所有人 ')
  fireEvent.keyDown(input, { key: 'Backspace' })
  expect(input.value).toBe('')
  fireEvent.click(screen.getByTitle('提及成员'))
  fireEvent.change(input, { target: { value: '@ALL' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: '发送' })) })
  expect(window.api.workRequest).toHaveBeenCalledWith(expect.objectContaining({
    op: 'room_send', body: '@所有人', mentions: [], refs: [{ kind: 'all', id: 'all', start: 0, end: 4 }],
  }))
})

it('retains the right same-name ID after edits and never notifies a namesake for a task', () => {
  const body = '@同名 @同名 '
  const first = { kind: 'task' as const, id: 'one', start: 0, end: 3 }
  const second = { ...first, id: 'two', start: 4, end: 7 }
  expect(adjustRefs(body, '@同名 ', 4, [first, second])).toEqual([first])
  const remaining = adjustRefs(body, '@同名 ', 0, [first, second])
  expect(remaining).toEqual([{ ...first, id: 'two' }])
  const edited = '  😀@同名 '
  const refs = adjustRefs('@同名 ', edited, 4, remaining)
  expect(outgoingText(edited, refs, new Map([['b', '同名']]))).toEqual({
    body: '😀@同名', mentions: [], refs: [{ ...second, start: 2, end: 5 }],
  })
  expect(adjustRefs(edited, '  😀@名字 ', 7, refs)).toEqual([])
})

it('keeps @ for members and inserts checked resources at the saved caret in selection order', async () => {
  open('/projects/pc')
  vi.mocked(window.api.workRequest).mockResolvedValue({ items: [], cursor: 0, seen: 0, more: false })
  act(() => useAppStore.setState(s => ({ work: { ...s.work, roomProtocol: 2 } })))
  fireEvent.click(screen.getByText('沟通'))
  await screen.findByText('还没有消息，和项目成员打个招呼吧')
  const input = screen.getByLabelText('项目消息输入框') as HTMLTextAreaElement
  fireEvent.change(input, { target: { value: '@' } })
  expect(screen.getAllByRole('option')).toHaveLength(1)
  fireEvent.change(input, { target: { value: '@周报' } })
  expect(screen.queryByRole('option')).toBeNull()
  fireEvent.change(input, { target: { value: '请看 详情', selectionStart: 3, selectionEnd: 3 } })
  fireEvent.click(screen.getByTitle('引用任务'))
  fireEvent.click(screen.getByRole('checkbox', { name: /生成周报/ }))
  fireEvent.click(screen.getByRole('button', { name: '取消' }))
  expect(input.value).toBe('请看 详情')
  fireEvent.click(screen.getByTitle('引用计划'))
  const filter = screen.getByLabelText('搜索计划')
  fireEvent.change(filter, { target: { value: '汇总' } })
  fireEvent.click(screen.getByRole('checkbox', { name: /汇总任务/ }))
  fireEvent.change(filter, { target: { value: '导出' } })
  fireEvent.click(screen.getByRole('checkbox', { name: /导出周报/ }))
  expect(screen.getByText('已选 2 项')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '插入' }))
  expect(input.value).toBe('请看 汇总任务 导出周报 详情')
  input.setSelectionRange(8, 8)
  fireEvent.keyDown(input, { key: 'Backspace' })
  expect(input.value).toBe('请看 导出周报 详情')
  await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }) })
  expect(window.api.workRequest).toHaveBeenCalledWith(expect.objectContaining({
    op: 'room_send', body: '请看 导出周报 详情', mentions: [],
    refs: [{ kind: 'plan', id: '1', start: 3, end: 7 }],
  }))
})

it('uses the asset hierarchy and ordering for multi-select, including nested search results', async () => {
  const [first, second] = project.assets!
  const folder = { ...first, kind: 'folder' as const }
  const assets = [
    { ...folder, id: 'req', name: '原始需求', sortIndex: 2 },
    { ...second, name: '说明.md', parent: 'req' },
    { ...folder, id: 'arch', name: '技术架构', sortIndex: 1 },
    { ...folder, id: 'design', name: '设计', parent: 'arch' },
    { ...first, name: '说明.md', parent: 'design' },
    { ...folder, id: 'empty', name: '空目录' },
  ]
  open('/projects/pc', [{ ...project, assets }])
  fireEvent.click(screen.getByRole('button', { name: /资产/ }))
  const tree = () => Array.from(document.querySelectorAll('.asset-tree .asset-item'), row =>
    [row.querySelector('.asset-label > span')?.textContent ?? row.textContent, (row as HTMLElement).style.paddingLeft])
  const original = tree()
  expect(original.map(([label]) => label)).toEqual(
    ['全部文件', '技术架构', '设计', '说明.md', '原始需求', '说明.md', '空目录'])
  vi.mocked(window.api.workRequest).mockResolvedValue({ items: [], cursor: 0, seen: 0, more: false })
  act(() => useAppStore.setState(s => ({ work: { ...s.work, roomProtocol: 2 } })))
  fireEvent.click(screen.getByText('沟通'))
  await screen.findByText('还没有消息，和项目成员打个招呼吧')
  fireEvent.click(screen.getByTitle('引用文档'))
  expect(tree()).toEqual(original)
  const dialog = within(screen.getByRole('dialog', { name: '选择文档' }))
  expect(dialog.getAllByRole('checkbox')).toHaveLength(2)
  fireEvent.click(dialog.getAllByRole('checkbox')[0])
  fireEvent.click(dialog.getByRole('button', { name: '技术架构' }))
  expect(dialog.queryByText('设计')).toBeNull()
  fireEvent.click(dialog.getByRole('checkbox'))
  const input = dialog.getByLabelText('搜索文档')
  fireEvent.change(input, { target: { value: '设计' } })
  expect(dialog.getByRole('button', { name: '技术架构' }).getAttribute('aria-expanded')).toBe('true')
  expect(dialog.queryByText('原始需求')).toBeNull()
  expect(dialog.getByRole('checkbox', { checked: true })).toBeTruthy()
  fireEvent.change(input, { target: { value: '' } })
  expect(dialog.queryByText('设计')).toBeNull()
  fireEvent.click(dialog.getByRole('button', { name: '全部文件' }))
  expect(dialog.getAllByRole('checkbox', { checked: true })).toHaveLength(2)
  fireEvent.click(dialog.getByRole('button', { name: '插入' }))
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: '发送' })) })
  expect(window.api.workRequest).toHaveBeenCalledWith(expect.objectContaining({
    op: 'room_send', body: '说明.md 说明.md', refs: [
      { kind: 'file', id: 'v1', start: 0, end: 5 },
      { kind: 'file', id: 'v2', start: 6, end: 11 },
    ],
  }))
})

it('shows local times on each bubble and separates dates even one minute apart', async () => {
  open('/projects/pc')
  act(() => useAppStore.setState(s => ({ work: { ...s.work, roomProtocol: 1 } })))
  const items = [0, 1, 52].map((minutes, i) => ({
    id: i + 1, revision: i + 1, sender: i ? 'a' : 'b', body: '消息' + i,
    created: new Date(2024, 11, 31, 23, 59 + minutes).getTime(),
  }))
  vi.mocked(window.api.workRequest).mockResolvedValue({ items, cursor: 3, seen: 3, more: false })
  fireEvent.click(screen.getByText('沟通'))
  await screen.findByText('消息2')
  expect(document.querySelector('.room-row:not(.own) time')?.textContent).toBe('23:59')
  expect(Array.from(document.querySelectorAll('.room-row.own time'), el => el.textContent)).toEqual(['00:00', '00:51'])
  expect(Array.from(document.querySelectorAll('.room-divider'), el => el.textContent)).toEqual(['2024年12月31日', '2025年1月1日'])
})

it('coalesces room updates without dropping a response that is still in flight', async () => {
  open('/projects/pc')
  let finish!: (value:unknown) => void
  const request = vi.mocked(window.api.workRequest)
  request.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  request.mockResolvedValue({items:[],cursor:12,seen:0,more:false})
  function push(roomSignal:number) {
    act(() => useAppStore.setState(s => ({work:{...s.work, roomProtocol:1, roomSignal}})))
  }
  push(1)
  fireEvent.click(screen.getByText('沟通'))
  push(2)
  push(3)
  expect(request).toHaveBeenCalledTimes(1)
  await act(async () => finish({items:[{id:12,body:'第一批消息',sender:'a',created:Date.now(),revision:12}],cursor:12,seen:0,more:false}))
  expect(screen.getByText('第一批消息')).toBeTruthy()
  expect(request).toHaveBeenCalledTimes(2)
  expect(request).toHaveBeenLastCalledWith(expect.objectContaining({op:'room_history',after:12}))
})

it('summarizes project events by day and operator and filters progress independently of team changes', () => {
  const created = new Date(2026, 11, 25, 9).getTime()
  const base = { created, actor: 'a' }
  open('/projects/pc', [{ ...project, plans: [{ ...project.plans![0], updated: created + 1000, rev: 1 }],
    events: [
      { ...base, rev: 1, op: 'member_add', detail: { member: 'b' } },
      { ...base, rev: 2, op: 'member_add', detail: { member: 'c' } },
      { ...base, rev: 3, op: 'settings' },
      { ...base, rev: 4, op: 'capabilities', detail: { enabled: true } },
      { ...base, rev: 5, op: 'capabilities', detail: { enabled: true } },
      { ...base, rev: 6, op: 'renew' },
      { ...base, rev: 7, op: 'unknown' },
    ],
  }])
  const { work } = useAppStore.getState()
  act(() => useAppStore.setState({ work: { ...work, people: [
    { id: 'a', name: '林晨' }, { id: 'b', name: '张明远' }, { id: 'c', name: '周然' },
  ] } }))
  expect(screen.getAllByText('添加了成员')).toHaveLength(1)
  expect(screen.getByText('周然、张明远')).toBeTruthy()
  expect(screen.getByText('2 次')).toBeTruthy()
  expect(screen.queryByText('更新项目')).toBeNull()
  expect(screen.queryByText('更新项目设置')).toBeNull()
  expect(document.querySelector('.activity-row')?.textContent).toContain('导出周报')
  fireEvent.click(screen.getByText('团队变更'))
  expect(screen.queryByText('更新目标计划')).toBeNull()
  fireEvent.click(screen.getByText('项目进展'))
  expect(screen.queryByText('添加了成员')).toBeNull()
  expect(screen.getByText('更新目标计划')).toBeTruthy()
})

it('shows verifiable delivery details and keeps long reports expandable', () => {
  const base = { actor: 'b', created: Date.now() }
  open('/projects/pc', [{ ...project, files: [{ id: 'f', filename: '部署说明.pdf' }], events: [
    { ...base, rev: 0, op: 'upload', detail: { id: 'f', kind: 'build' } },
    { ...base, rev: 1, op: 'verify', detail: { results: ['pass', 'fail', 'missing'], report: '回归检查'.repeat(40) } },
    { ...base, rev: 2, op: 'return', detail: { reason: '缺少离线验证' } },
  ] }])
  expect(screen.getByText('部署说明.pdf')).toBeTruthy()
  expect(screen.getByText('缺少离线验证')).toBeTruthy()
  expect(screen.getByText(/通过 1 项 · 未通过 1 项 · 待补充 1 项/)).toBeTruthy()
  fireEvent.click(screen.getByText('展开全文'))
  expect(screen.getByText('收起').getAttribute('aria-expanded')).toBe('true')
  fireEvent.click(screen.getByText('提交了验证结果'))
  const detail = within(screen.getByRole('complementary',{name:'动态详情'}))
  expect(detail.getByText('未通过 1 项')).toBeTruthy()
  expect(detail.getByText('待补充 1 项')).toBeTruthy()
  expect(detail.getByText('回归检查'.repeat(40))).toBeTruthy()
})

it('links near-term work to the exact task, then clears the selection for overall task progress', () => {
  const task = { ...project.tasks![0], status: 'todo', due: '2027-01-08', plan: '1', rev: 0 }
  const tasks = [task, { ...task, id: 'x', title: '已撤销', status: 'cancelled' },
    { ...task, id: 'y', title: '已发布', status: 'done' }]
  open('/projects/pc', [{ ...project, tasks }])
  expect(screen.getByRole('button', { name: '查看任务' }).textContent).toContain('已完成 1 / 2')
  expect(screen.queryByText('已撤销')).toBeNull()
  expect(screen.queryByText('已发布')).toBeNull()
  fireEvent.click(screen.getByTitle('生成周报'))
  expect(screen.getByRole('row',{name:/生成周报/}).getAttribute('aria-current')).toBe('true')
  expect(within(screen.getByRole('complementary',{name:'任务详情'})).getByRole('heading',{name:'生成周报'})).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'返回动态'}))
  fireEvent.click(screen.getByRole('button', { name: '查看任务' }))
  expect(screen.getByRole('table', { name: '任务列表' })).toBeTruthy()
  expect(document.querySelector('tr[aria-current]')).toBeNull()
})

it('shows only the project grants even when the employee has other catalog entries', () => {
  open('/projects/pc', [{ ...project, skills: ['s'], connectors: ['c'], experts: [{ id: 'e' }] }])
  expect(screen.queryByRole('complementary')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '项目配置' }))
  const { work } = useAppStore.getState()
  act(() => useAppStore.setState({ work: {
    ...work, agents: [{ id: 'e', role: '项目管理专家' }],
    catalog: {
      skills: { s: { name: '项目分析', description: '' }, other: { name: '其他项目技能', description: '' } },
      connectors: { c: { name: '项目数据' } },
    },
  } }))
  const panel = screen.getByRole('complementary').textContent
  for (const name of ['项目管理专家', '项目分析', '项目数据']) expect(panel).toContain(name)
  expect(panel).not.toContain('其他项目技能')
})

it('uses stage tasks for progress when the project has no separate plans', () => {
  open('/projects/pc', [{ ...project, canManage: true, plans: [] }])
  expect(screen.getByText('已完成 0 / 2')).toBeTruthy()
  expect(screen.queryByText('目标计划进度')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '目标计划' }))
  expect(screen.getByRole('region', { name: '目标计划' }).textContent).toContain('生成周报')
  expect(screen.queryByRole('button', { name: /修改计划状态/ })).toBeNull()
  expect(screen.getByRole('button', { name: '新建目标计划' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '生成周报' }))
  expect(screen.getByRole('complementary', {name:'任务详情'})).toBeTruthy()
  expect(screen.getByRole('region', { name: '项目任务' })).toBeTruthy()
  expect(screen.queryByText('周报可导出')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '项目配置' }))
  expect(screen.getByRole('complementary').textContent).toContain('周报可导出')
})

it('keeps plan search and scope across views and restores the complete board on reset', () => {
  open('/projects/pc', [{ ...project, canManage: true, plans: [
    { ...project.plans![0], assignee: 'a', due: '2000-01-01', description: '同步研发进度' },
    { ...project.plans![1], assignee: 'a', due: '2000-01-01' },
    { id: '3', title: '发布预告', stage: 'todo', assignee: 'b' },
  ] }])
  fireEvent.click(screen.getByRole('button', { name: '查看目标计划' }))
  expect(screen.queryByText('发起项目对话')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '我负责的 2' }))
  expect(screen.queryByText('发布预告')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '已逾期 1' }))
  const search = screen.getByLabelText('搜索项目目标计划')
  fireEvent.change(search, { target: { value: '研发' } })
  fireEvent.click(screen.getByText('列表'))
  expect(screen.getByRole('table', { name: '目标计划列表' }).textContent).toContain('导出周报')
  expect(screen.getByRole('button', { name: '已逾期 1' }).getAttribute('aria-pressed')).toBe('true')
  fireEvent.change(search, { target: { value: '汇总' } })
  fireEvent.click(screen.getByText('看板'))
  expect(screen.getByText('没有符合条件的目标计划')).toBeTruthy()
  fireEvent.click(screen.getByText('清除筛选'))
  const board = screen.getByLabelText('目标计划管理')
  expect(board.querySelectorAll('.plan-lane')).toHaveLength(4)
  expect(board.querySelectorAll('.plan-item .plan-description')).toHaveLength(3)
  expect(screen.getByText('发布预告').closest('section')?.dataset.stage).toBe('todo')
  expect(screen.getByText('汇总任务')).toBeTruthy()
  expect(window.api.workRequest).not.toHaveBeenCalled()
})

it('sorts the plan list with undated plans last, preserves versions and keeps task links separate from editing', async () => {
  const tasks = ['done', 'todo', 'cancelled'].map((status, i) => ({
    id: String(i), plan: '1', status, title: '子任务' + i, assignee: 'a', rev: 1,
  }))
  open('/projects/pc', [{ ...project, canManage: true, tasks, plans: [
    { id: '0', title: '未排期', stage: 'todo' },
    { ...project.plans![0], due: '2027-12-01', rev: 5 },
    { ...project.plans![1], due: '2027-01-01', rev: 4 },
  ] }])
  fireEvent.click(screen.getByRole('button', { name: '查看目标计划' }))
  const progress = () => screen.getByRole('button', { name: '查看「导出周报」的任务' })
  expect(progress().textContent).toContain('1 / 2')
  fireEvent.click(screen.getByText('列表'))
  const titles = () => screen.getAllByRole('rowheader').map(el => el.textContent)
  fireEvent.click(screen.getByText('截止日期'))
  expect(titles()).toEqual(['汇总任务', '导出周报', '未排期'])
  fireEvent.click(screen.getByText('截止日期'))
  expect(titles()).toEqual(['导出周报', '汇总任务', '未排期'])
  fireEvent.click(screen.getByText('截止日期'))
  expect(titles()).toEqual(['未排期', '导出周报', '汇总任务'])
  fireEvent.click(screen.getByText('导出周报'))
  fireEvent.click(screen.getByRole('button', {name:'编辑目标计划'}))
  expect(screen.queryByText('删除目标计划')).toBeNull()
  fireEvent.change(screen.getByLabelText('目标计划名称'), { target: { value: '导出文档' } })
  await act(async () => { fireEvent.click(screen.getByText('保存更改')) })
  expect(window.api.workRequest).toHaveBeenCalledWith(expect.objectContaining({
    op: 'save_plan', id: '1', rev: 5, title: '导出文档', stage: 'doing',
  }))
  expect(progress().textContent).toContain('1 / 2')
  fireEvent.click(progress())
  expect(screen.getByRole('button', { name: /目标计划 · 导出周报/ })).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /^目标计划\s*3$/ }))
  expect(screen.getByRole('table', { name: '目标计划列表' })).toBeTruthy()
})

it('shows paused and review plans together and keeps offline changes read-only in both views', () => {
  open('/projects/pc', [{ ...project, canManage: true, plans: [
    { id: '1', title: '已提测', stage: 'review', rev: 2 },
    { id: '2', title: '暂停发布', stage: 'paused', rev: 1 },
  ] }])
  fireEvent.click(screen.getByRole('button', { name: '查看目标计划' }))
  act(() => useAppStore.setState({ work: { ...useAppStore.getState().work, error: '离线' } }))
  expect(screen.getByText('已提测').closest('section')?.dataset.stage).toBe('review')
  expect(screen.getByText('暂停发布').closest('section')?.dataset.stage).toBe('paused')
  expect(screen.queryByText('新建目标计划')).toBeNull()
  fireEvent.click(screen.getByText('列表'))
  fireEvent.click(screen.getByText('已提测'))
  expect(screen.getByRole('complementary', { name: '目标计划详情' })).toBeTruthy()
  expect(screen.queryByText('保存更改')).toBeNull()
})

it('moves a dropped card immediately without a banner and keeps it in place when the cloud update arrives late', async () => {
  const plan = { ...project.plans![0], rev: 4 }
  const editable = { ...project, canManage: true, plans: [plan] }
  open('/projects/pc', [editable])
  fireEvent.click(screen.getByRole('button', { name: '查看目标计划' }))
  const state = useAppStore.getState()
  window.api.getState = vi.fn().mockResolvedValue({ ...state, work: {
    ...state.work, projects: [{ ...editable, plans: [{ ...plan, stage: 'review', rev: 5 }] }],
  } })
  const stage = () => screen.getByText(plan.title).closest('section')?.dataset.stage
  const source = screen.getByText(plan.title).closest('button')!
  const target = screen.getByTitle('新建待验收目标计划').closest('section')!
  fireEvent.dragStart(source, { dataTransfer: { setData: vi.fn() } })
  fireEvent.dragOver(target)
  expect(target.dataset.target).toBe('true')
  expect(screen.queryByText('拖到此处')).toBeNull()
  fireEvent.drop(target)
  expect(stage()).toBe('review')
  expect(screen.getByRole('status').classList.contains('sr-only')).toBe(true)
  expect(window.api.workRequest).toHaveBeenCalledWith(expect.objectContaining({ op: 'save_plan', id: plan.id, rev: 4, stage: 'review' }))
  await act(async () => {})
  expect(screen.queryByRole('status')).toBeNull()
  expect(stage()).toBe('review')
  expect(useAppStore.getState().work.projects?.[0].plans?.[0].rev).toBe(5)
})

it('leaves cancelled drags alone and rolls back a rejected move without inserting a board row', async () => {
  const plan = { ...project.plans![0], rev: 3 }
  open('/projects/pc', [{ ...project, canManage: true, plans: [plan] }])
  fireEvent.click(screen.getByRole('button', { name: '查看目标计划' }))
  const source = screen.getByText(plan.title).closest('button')!
  const target = screen.getByTitle('新建已完成目标计划').closest('section')!
  const dataTransfer = { setData: vi.fn() }
  fireEvent.dragStart(source, { dataTransfer })
  fireEvent.dragOver(target)
  fireEvent.dragEnd(source)
  expect(target.dataset.target).toBe('false')
  expect(window.api.workRequest).not.toHaveBeenCalled()
  vi.mocked(window.api.workRequest).mockRejectedValueOnce(Error('云端拒绝更新'))
  fireEvent.dragStart(source, { dataTransfer })
  fireEvent.drop(target)
  expect(screen.getByText(plan.title).closest('section')?.dataset.stage).toBe('done')
  expect((await screen.findByRole('dialog', { name: '目标计划状态更新失败' })).textContent).toContain('云端拒绝更新')
  fireEvent.click(screen.getByRole('button', { name: '知道了' }))
  expect(screen.getByText(plan.title).closest('section')?.dataset.stage).toBe('doing')
  expect(screen.queryByRole('status')).toBeNull()
})

it('creates in the selected lane and preserves the form if the server rejects the change', async () => {
  open('/projects/pc', [{ ...project, canManage: true, plans: [], tasks: [] }])
  fireEvent.click(screen.getByRole('button', { name: '目标计划' }))
  fireEvent.click(screen.getByTitle('新建待验收目标计划'))
  const title = screen.getByLabelText('目标计划名称') as HTMLInputElement
  fireEvent.change(title, { target: { value: ' ' } })
  fireEvent.click(screen.getByText('创建目标计划'))
  expect(window.api.workRequest).not.toHaveBeenCalled()
  fireEvent.change(title, { target: { value: '演示验收' } })
  vi.mocked(window.api.workRequest).mockRejectedValueOnce(Error('目标计划名称重复'))
  fireEvent.click(screen.getByText('创建目标计划'))
  expect(await screen.findByText('目标计划名称重复')).toBeTruthy()
  expect(title.value).toBe('演示验收')
  expect(window.api.workRequest).toHaveBeenCalledWith({
    op: 'save_plan', project: 'pc', title: '演示验收', stage: 'review', description: '', assignee: '', due: '',
  })
})

it('keeps unsaved text when the version changes and stops further updates', () => {
  const plan = { ...project.plans![0], rev: 0 }
  const editable = { ...project, canManage: true, plans: [plan] }
  open('/projects/pc', [editable])
  fireEvent.click(screen.getByRole('button', { name: '查看目标计划' }))
  fireEvent.click(screen.getByText(plan.title))
  fireEvent.click(screen.getByRole('button', {name:'编辑目标计划'}))
  fireEvent.change(screen.getByLabelText('目标计划名称'), { target: { value: '本地编辑' } })
  const { work } = useAppStore.getState()
  act(() => useAppStore.setState({ work: { ...work, projects: [{ ...editable, plans: [{ ...plan, rev: 1 }] }] } }))
  expect(screen.getByRole('alert').textContent).toContain('修改或删除')
  expect(screen.getByDisplayValue('本地编辑').hasAttribute('readonly')).toBe(true)
  expect(screen.queryByText('保存更改')).toBeNull()
  expect(screen.queryByText('删除目标计划')).toBeNull()
  expect(window.api.workRequest).not.toHaveBeenCalled()
})

it('requires explicit confirmation to delete a cloud plan', async () => {
  open('/projects/pc', [{ ...project, canManage: true, plans: [{ ...project.plans![0], rev: 0 }] }])
  fireEvent.click(screen.getByRole('button', { name: '查看目标计划' }))
  fireEvent.click(screen.getByText('导出周报'))
  fireEvent.click(screen.getByRole('button', {name:'编辑目标计划'}))
  fireEvent.click(screen.getByText('删除目标计划'))
  expect(window.api.workRequest).not.toHaveBeenCalled()
  const dialog = within(screen.getByRole('dialog', { name: '删除目标计划？' }))
  await act(async () => { fireEvent.click(dialog.getByText('确认删除')) })
  expect(window.api.workRequest).toHaveBeenCalledWith({ op: 'delete_plan', project: 'pc', id: '1', rev: 0 })
})

it.each([{ canManage: false }, { canManage: true, phase: 'archived' }])('provides read-only plan details for %o', patch => {
  open('/projects/pc', [{ ...project, ...patch, plans: [{ ...project.plans![0], rev: 1 }] }])
  fireEvent.click(screen.getByRole('button', { name: '查看目标计划' }))
  expect(screen.queryByText('新建目标计划')).toBeNull()
  fireEvent.click(screen.getByText('导出周报'))
  expect(screen.getByRole('complementary', { name: '目标计划详情' })).toBeTruthy()
  expect(screen.queryByText('删除目标计划')).toBeNull()
  expect(screen.queryByText('保存更改')).toBeNull()
})

const cloudTask = { ...project.tasks![0], status: 'todo', plan: '1', rev: 0, criteria: '文件可下载' }

it('shows the common plan once, previews each task and keeps plan progress independent of the list filters', () => {
  const tasks = [
    { ...cloudTask, description: '按部门生成报表' },
    { ...cloudTask, id: 'done', title: '导出文件', status: 'done', assignee: 'b' },
    { ...cloudTask, id: 'cancel', title: '发送邮件', status: 'cancelled', assignee: 'b' },
  ]
  open('/projects/pc?task=mine', [{ ...project, plans: [project.plans![0]], tasks }])
  fireEvent.click(screen.getByRole('button', { name: '视图' }))
  fireEvent.click(screen.getByText('摘要'))
  const table = screen.getByRole('table', { name: '任务列表' })
  expect(table.textContent).not.toContain('导出周报')
  expect(screen.getByRole('row', { name: /生成周报/ }).textContent).toContain('按部门生成报表')
  expect(screen.getByRole('row', { name: /导出文件/ }).textContent).toContain('文件可下载')
  fireEvent.click(screen.getByRole('button', { name: '我负责的 1' }))
  expect(screen.getByText('已完成 1 / 2')).toBeTruthy()
  expect(table.textContent).not.toContain('导出文件')
})

it('counts overdue calendar days only for unfinished tasks before today', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    vi.setSystemTime(new Date(2028, 2, 1, 0, 15))
    const tasks = [
      { ...cloudTask, due: '2028-02-28' },
      { ...cloudTask, id: 'today', due: '2028-03-01' },
      { ...cloudTask, id: 'done', status: 'done', due: '2028-02-28' },
      { ...cloudTask, id: 'cancel', status: 'cancelled', due: '2028-02-28' },
    ]
    open('/projects/pc?task=mine', [{ ...project, tasks }])
    expect(within(screen.getByRole('table')).getByText(/逾期/).textContent).toBe('逾期 2 天')
    expect(screen.getByRole('button', { name: '已逾期 1' })).toBeTruthy()
  } finally {
    vi.useRealTimers()
  }
})

it('offers direct task chat and replaces project configuration with task details', () => {
  open('/projects/pc?task=mine', [{ ...project, canManage: true, tasks: [cloudTask] }])
  const state = useAppStore.getState()
  act(() => useAppStore.setState({ conversations: [
    { id: 'chat', title: '之前的项目对话', environment: { project: { projectId: 'pc' } } },
  ] as typeof state.conversations }))
  expect(screen.queryByText('之前的项目对话')).toBeNull()
  expect(screen.queryByText('周报可导出')).toBeNull()
  expect(screen.getByRole('button', { name: '发起任务对话 · 生成周报' })).toBeTruthy()
  fireEvent.click(screen.getByText('项目配置'))
  expect(screen.getByRole('complementary').textContent).toContain('周报可导出')
  fireEvent.click(screen.getByRole('row', { name: /生成周报/ }))
  expect(screen.getByRole('complementary', { name: '任务详情' })).toBeTruthy()
  expect(screen.queryByText('周报可导出')).toBeNull()
  expect(screen.getByRole('button', { name: '发起任务对话' })).toBeTruthy()
  act(() => useAppStore.setState({ conversations: state.conversations }))
})

it('filters overdue work, combines owner, plan, status and search, and restores the list', () => {
  const tasks = [
    { ...cloudTask, due: '2001-12-31' },
    { ...cloudTask, id: 'done', title: '已签字', due: '2001-01-01', status: 'done' },
    { ...cloudTask, id: 'cancel', title: '取消发布', due: '2001-01-02', status: 'cancelled' },
    { ...cloudTask, id: 'other', title: '样式核对', assignee: 'b', plan: '2' },
  ]
  open('/projects/pc?task=mine', [{ ...project, tasks }])
  const rows = () => screen.getAllByRole('row').slice(1).map(row => row.querySelector('.task-name')?.textContent)
  expect(screen.getByRole('row', { name: /样式核对/ }).textContent).toContain('汇总任务')
  expect(screen.getByText('已完成 1 / 3')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '已逾期 1' }))
  expect(rows()).toEqual(['生成周报'])
  fireEvent.click(screen.getByRole('button', { name: '我负责的 3' }))
  expect(rows()).toEqual(['生成周报'])
  fireEvent.click(screen.getByRole('button', { name: '已逾期 1' }))
  fireEvent.click(screen.getByRole('button', { name: '筛选' }))
  fireEvent.change(screen.getByLabelText('按目标计划筛选'), { target: { value: '["pc","1"]' } })
  expect(screen.getByRole('button', { name: /目标计划 · 导出周报/ })).toBeTruthy()
  expect(screen.getByText('已完成 1 / 2')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('按状态筛选'), { target: { value: '已完成' } })
  fireEvent.click(screen.getByRole('button', { name: '完成' }))
  expect(rows()).toEqual(['已签字'])
  fireEvent.change(screen.getByLabelText('搜索项目任务'), { target: { value: '周报以外' } })
  fireEvent.click(screen.getByText('清除筛选'))
  expect(rows()).toEqual(tasks.map(t => t.title))
  fireEvent.click(screen.getByText('截止日期'))
  expect(rows()).toEqual(['已签字', '取消发布', '生成周报', '样式核对'])
  fireEvent.click(screen.getByText('截止日期'))
  expect(rows()).toEqual(['生成周报', '取消发布', '已签字', '样式核对'])
})

it('guides managers to create a plan before adding tasks and keeps workflow steps read only', () => {
  open('/projects/pc?task=mine', [{ ...project, canManage: true, plans: [] }])
  expect(screen.queryByText('新建任务')).toBeNull()
  expect(screen.queryByText('编辑任务')).toBeNull()
  fireEvent.click(screen.getByText('前往目标计划'))
  expect(screen.getByText('新建目标计划')).toBeTruthy()
})

it('filters tasks from a plan and preselects that plan when creating a dependent task', async () => {
  open('/projects/pc', [{ ...project, canManage: true, tasks: [cloudTask] }])
  fireEvent.click(screen.getByRole('button', { name: '查看目标计划' }))
  const link = screen.getByRole('button', { name: '查看「汇总任务」的任务' })
  expect(link.textContent).toContain('关联任务 0')
  fireEvent.click(link)
  expect(screen.getByText('此目标计划还没有任务')).toBeTruthy()
  fireEvent.click(screen.getByText('新建任务'))
  expect((screen.getByRole('combobox', { name: '关联目标计划' }) as HTMLSelectElement).value).toBe('2')
  fireEvent.change(screen.getByLabelText('任务名称'), { target: { value: '验收' } })
  fireEvent.change(screen.getByLabelText('验收标准'), { target: { value: '签字' } })
  fireEvent.click(screen.getByText('前置任务'))
  fireEvent.click(screen.getByRole('checkbox'))
  await act(async () => { fireEvent.click(screen.getByText('创建任务')) })
  expect(window.api.workRequest).toHaveBeenCalledWith(expect.objectContaining({
    op: 'save_task', project: 'pc', plan: '2', title: '验收', status: 'todo', criteria: '签字', dependencies: ['mine'],
  }))
})

it('reads the saved task once when the state event has not arrived', async () => {
  const managed = { ...project, canManage: true, tasks: [cloudTask] }
  open('/projects/pc?task=mine', [managed])
  const state = useAppStore.getState()
  const updated = { ...managed, tasks: [{ ...cloudTask, rev: 1, title: '发布周报' }] }
  vi.mocked(window.api.workRequest).mockResolvedValueOnce({ id: 'mine' })
  window.api.getState = vi.fn().mockResolvedValue({ ...state, work: { ...state.work, projects: [updated] } })
  fireEvent.click(screen.getByText('生成周报'))
  fireEvent.click(screen.getByText('编辑任务'))
  fireEvent.change(screen.getByLabelText('任务名称'), { target: { value: '发布周报' } })
  fireEvent.click(screen.getByText('保存更改'))
  expect(await screen.findByRole('button', { name: '发布周报' })).toBeTruthy()
  expect(window.api.workRequest).toHaveBeenCalledTimes(1)
  expect(window.api.getState).toHaveBeenCalledTimes(1)
})

it('keeps the original revision on reassignment and requires confirmation before cancelling', async () => {
  open('/projects/pc?task=mine', [{ ...project, canManage: true, tasks: [cloudTask] }])
  fireEvent.click(screen.getByRole('button', { name: '生成周报' }))
  fireEvent.click(screen.getByText('编辑任务'))
  fireEvent.change(screen.getByRole('combobox', { name: '关联目标计划' }), { target: { value: '2' } })
  fireEvent.change(screen.getByRole('combobox', { name: '任务状态' }), { target: { value: 'cancelled' } })
  fireEvent.click(screen.getByText('取消任务'))
  expect(window.api.workRequest).not.toHaveBeenCalled()
  await act(async () => { fireEvent.click(screen.getByText('确认取消任务')) })
  expect(window.api.workRequest).toHaveBeenCalledWith(expect.objectContaining({
    op: 'save_task', project: 'pc', plan: '2', id: 'mine', rev: 0, status: 'cancelled',
  }))
})

it('keeps rejected edits visible and blocks submission when a newer task arrives', async () => {
  const managed = { ...project, canManage: true, tasks: [cloudTask] }
  open('/projects/pc?task=mine', [managed])
  fireEvent.click(screen.getByRole('button', { name: '生成周报' }))
  fireEvent.click(screen.getByText('编辑任务'))
  fireEvent.change(screen.getByLabelText('任务名称'), { target: { value: '本地名称' } })
  vi.mocked(window.api.workRequest).mockRejectedValueOnce(Error('任务名称重复'))
  fireEvent.click(screen.getByText('保存更改'))
  expect(await screen.findByText('任务名称重复')).toBeTruthy()
  act(() => useAppStore.setState({ work: { me: 'a', projects: [{ ...managed, tasks: [{ ...cloudTask, rev: 1 }] }] } }))
  expect(screen.getByDisplayValue('本地名称').hasAttribute('readonly')).toBe(true)
  expect(screen.queryByText('保存更改')).toBeNull()
})

it.each([{ canManage: false }, { canManage: true, phase: 'archived' }])('makes task details read only for %o', patch => {
  open('/projects/pc?task=mine', [{ ...project, ...patch, tasks: [cloudTask] }])
  expect(screen.queryByText('新建任务')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '生成周报' }))
  const details = screen.getByRole('complementary', { name: '任务详情' })
  expect(within(details).getByText('文件可下载')).toBeTruthy()
  expect(details.querySelector('input, select, textarea')).toBeNull()
  expect(screen.queryByText('保存更改')).toBeNull()
})

it('does not expose a project via a direct link after membership ends', () => {
  open('/projects/pc?task=mine', [])
  expect(screen.getByText('暂时无法查看项目')).toBeTruthy()
  expect(screen.queryByText('生成周报')).toBeNull()
})

it('opens a linked task and only offers a task conversation for its assignee', async () => {
  open('/projects/pc?task=mine')
  expect(screen.getByText('生成周报').closest('tr')?.getAttribute('aria-current')).toBe('true')
  expect(screen.getByText('测试')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '测试' }))
  expect(screen.queryByText('发起任务对话')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '关闭' }))
  fireEvent.click(screen.getByRole('button', { name: '生成周报' }))
  fireEvent.click(screen.getByRole('button', { name: '发起任务对话' }))
  expect(window.api.createConversation).toHaveBeenCalledWith('pc', 'mine')
  expect((await screen.findByRole('alert')).textContent).toBe('离线')
})

it('distinguishes assets with the same name by their update time', async () => {
  open('/projects/pc')
  fireEvent.click(screen.getByRole('button', { name: /资产/ }))
  expect(window.api.workRequest).not.toHaveBeenCalledWith(expect.objectContaining({op:'asset_read'}))
  const files = within(screen.getByRole('table',{name:'资产列表'}))
  fireEvent.click(files.getAllByRole('button',{name:'纪要'})[0])
  const body = await screen.findByRole('textbox', { name: 'Markdown 正文' }, { timeout: 5000 })
  expect(body.getAttribute('contenteditable')).toBe('false')
  expect(screen.queryByRole('toolbar', { name: '文档格式' })).toBeNull()
  const dates = Array.from(document.querySelectorAll('.asset-tree time'), (el) => el.textContent)
  expect(new Set(dates).size).toBe(2)
})

it('renders editable Markdown in one pane without changing the original on load', async () => {
  const change = vi.fn()
  const text = '# 验收清单\n\n| 场景 | 状态 |\n| --- | --- |\n| 导出 | 通过 |'
  render(<AssetMarkdown text={text} editable autoFocus={false} onChange={change} />)
  const body = await screen.findByRole('textbox', { name: 'Markdown 正文' })
  expect(body.getAttribute('contenteditable')).toBe('true')
  expect(body.querySelector('h1')?.textContent).toBe('验收清单')
  expect(body.querySelector('td')?.textContent).toBe('导出')
  expect(screen.getByRole('toolbar', { name: '文档格式' })).toBeTruthy()
  expect(change).not.toHaveBeenCalled()
})

it('navigates nested Markdown headings and renders embedded images for read-only members', async () => {
  const image = 'data:image/png;base64,AA=='
  const text = '# 需求\n\n## 说明\n\n![图示](' + image + ')\n\n![外部](https://example.com/a.png)'
  const change = vi.fn()
  render(<AssetMarkdown text={text} editable={false} autoFocus={false} onChange={change} />)
  const link = await screen.findByRole('button', { name: '说明' })
  const heading = screen.getByRole('heading', { name: '说明' })
  Object.defineProperty(link.closest('.outline-frame'), 'clientWidth', { value: 900 })
  heading.scrollIntoView = vi.fn()
  fireEvent.click(link)
  expect(heading.scrollIntoView).toHaveBeenCalled()
  expect(link.getAttribute('aria-current')).toBe('location')
  expect(link.closest('.outline-frame')?.getAttribute('data-side')).toBe('left')
  expect(screen.getByAltText('图示').getAttribute('src')).toBe(image)
  expect(screen.queryByAltText('外部')).toBeNull()
  expect(screen.queryByRole('button', { name: '插入图片' })).toBeNull()
  expect(change).not.toHaveBeenCalled()
})

it.each(['picker', 'paste', 'drop'])(
  'embeds an image from %s in Markdown and keeps front matter',
  async (method) => {
    vi.stubGlobal(
      'Image',
      class {
        async decode() {}
      },
    )
    const change = vi.fn()
    const text = '---\ntitle: example\n---\n正文'
    render(<AssetMarkdown text={text} editable autoFocus={false} onChange={change} />)
    const body = await screen.findByRole('textbox', { name: 'Markdown 正文' })
    const files = [new File(['test'], '流程.png', { type: 'image/png' })]
    if (method === 'paste') fireEvent.paste(body, { clipboardData: { files } })
    if (method === 'drop') {
      Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null })
      try {
        fireEvent.drop(body, { dataTransfer: { files }, clientX: 1, clientY: 1 })
      } finally {
        Reflect.deleteProperty(document, 'elementFromPoint')
      }
    }
    if (method === 'picker') {
      const picker = document.querySelector<HTMLInputElement>('input[type=file]')!
      const click = vi.spyOn(picker, 'click')
      fireEvent.click(screen.getByRole('button', { name: '插入图片' }))
      expect(click).toHaveBeenCalled()
      fireEvent.change(picker, { target: { files } })
    }
    const image = await screen.findByAltText('流程.png')
    expect(image.getAttribute('src')).toBe('data:image/png;base64,dGVzdA==')
    const saved = change.mock.calls.at(-1)?.[0]
    expect(saved).toContain('![流程.png](data:image/png;base64,dGVzdA==)')
    expect(saved).toMatch(/^---\ntitle: example\n---\n/)
    expect(saved).toContain('正文')
  },
)

it('rejects an unsupported image type before changing the draft', async () => {
  const change = vi.fn()
  render(<AssetMarkdown text="正文" editable autoFocus={false} onChange={change} />)
  const body = await screen.findByRole('textbox', { name: 'Markdown 正文' })
  fireEvent.paste(body, {
    clipboardData: { files: [{ name: 'vector.svg', type: 'image/svg+xml' }] },
  })
  expect((await screen.findByRole('alert')).textContent).toContain('请选择 PNG')
  expect(change).not.toHaveBeenCalled()
})

it('keeps a page directory navigable after collapsing and reopening it', () => {
  const jump = vi.fn()
  render(
    <DocumentOutline title="页码目录" items={pageList(2)} current={0} onSelect={jump}>
      <div>正文</div>
    </DocumentOutline>,
  )
  fireEvent.click(screen.getByRole('button', { name: '收起目录' }))
  expect(screen.queryByText('第 2 页')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '展开目录' }))
  fireEvent.click(screen.getByText('第 2 页'))
  expect(jump).toHaveBeenCalledWith(1)
})

it('summarizes linked work once per task and separates pending AI decisions, running turns and cancelled work',() => {
  const row = {plan:'1',assignee:'a',due:'2000-01-01'}
  open('/projects/pc',[{...project,canManage:true,plans:project.plans?.map(p=>({...p,rev:3})),
    tasks:[{...row,id:'x',title:'首条',status:'review'},{...row,id:'y',title:'下一条',status:'doing'},
      {...row,id:'c',title:'取消项',status:'cancelled'},{...row,id:'d',title:'完成项',status:'done'}]}])
  const conversations = ['x','y','c'].map(id=>({id,environment:{project:{projectId:'pc',taskId:id}},messages:[]}))
  const state = useAppStore.getState()
  act(()=>useAppStore.setState({conversations:conversations as unknown as typeof state.conversations,
    runStates:{x:'待回答',y:'执行中',c:'待审批'}}))
  fireEvent.click(screen.getByRole('button',{name:'查看目标计划'}))
  const card = screen.getByTitle('导出周报').closest('article')!
  for (const label of ['逾期 2','待验收 1','AI 待处理 1','AI 运行 1','1 / 3']) expect(card.textContent).toContain(label)
  fireEvent.click(screen.getByRole('button',{name:'筛选'}))
  fireEvent.change(screen.getByLabelText('按任务进度筛选'),{target:{value:'AI 待处理'}})
  fireEvent.click(screen.getByRole('button',{name:'完成'}))
  expect(screen.queryByTitle('汇总任务')).toBeNull()
  fireEvent.click(screen.getByTitle('导出周报'))
  fireEvent.click(screen.getByRole('button',{name:'团队讨论'}))
  expect(screen.getByText('当前项目服务不支持关联讨论。')).toBeTruthy()
  expect(window.api.workRequest).not.toHaveBeenCalled()
})

it('restores plan board position after visiting the linked task list',() => {
  open('/projects/pc', [{...project,tasks:[{...project.tasks![0],plan:'1'}]}])
  fireEvent.click(screen.getByRole('button',{name:'查看目标计划'}))
  const lane = () => screen.getByTitle('导出周报').closest('.task-cards')!
  const area = () => screen.getByTitle('导出周报').closest('.tasks-scroll')!
  fireEvent.scroll(lane(),{target:{scrollTop:132}})
  fireEvent.scroll(area(),{target:{scrollLeft:85}})
  fireEvent.click(screen.getByRole('button',{name:'查看「导出周报」的任务'}))
  fireEvent.click(screen.getByRole('button',{name:/^目标计划\s*2$/}))
  expect(lane().scrollTop).toBe(132)
  expect(area().scrollLeft).toBe(85)
})

it('searches verified event content, filters by date, actor and category and separates historical exceptions', () => {
  const now = Date.now()
  const item = {actor:'a',created:now}
  open('/projects/pc',[{...project,events:[
    {...item,rev:1,op:'return',detail:{reason:'请补齐签字凭证'}},
    {...item,rev:2,op:'verify',actor:'b',detail:{results:['fail'],report:'验证凭证失败'}},
    {...item,rev:3,op:'finish',detail:{report:'凭证已归档'}},
    {...item,rev:4,op:'return',created:now-12*86400000,detail:{reason:'历史凭证'}},
    {...item,rev:5,op:'member_add',detail:{member:'b'}},
  ]}])
  act(()=>useAppStore.setState(s=>({work:{...s.work,people:[{id:'a',name:'林晨'},{id:'b',name:'周然'}]}})))
  const scopes = within(screen.getByRole('group',{name:'筛选动态'}))
  expect(scopes.getByRole('button',{name:/项目进展/}).textContent).toContain('1')
  fireEvent.click(scopes.getByRole('button',{name:/异常记录/}))
  expect(document.querySelectorAll('.activity-row')).toHaveLength(3)
  const search = screen.getByLabelText('搜索动态')
  fireEvent.change(search,{target:{value:'凭证'}})
  fireEvent.click(screen.getByRole('button',{name:'筛选'}))
  fireEvent.change(screen.getByLabelText('按时间范围筛选'),{target:{value:'近 7 天'}})
  fireEvent.change(screen.getByLabelText('按操作人筛选'),{target:{value:'a'}})
  expect(document.querySelectorAll('.activity-row')).toHaveLength(1)
  expect(screen.getByText('请补齐签字凭证')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('按动态类型筛选'),{target:{value:'delivery'}})
  fireEvent.click(screen.getByRole('button',{name:'完成'}))
  expect(screen.getByText('凭证已归档')).toBeTruthy()
  fireEvent.change(search,{target:{value:'无匹配'}})
  fireEvent.click(screen.getByRole('button',{name:'清除筛选'}))
  expect(document.querySelectorAll('.activity-row')).toHaveLength(5)
  fireEvent.change(search,{target:{value:'周然'}})
  expect(document.querySelectorAll('.activity-row')).toHaveLength(2)
})

it('shows each merged member change and restores grouped activity, layout and scroll after visiting a plan', () => {
  const now = Date.now()
  const data = {...project,plans:[{...project.plans![0],rev:1,updated:now}],events:[
    {actor:'a',op:'member_add',created:now,rev:1,detail:{member:'b'}},
    {actor:'a',op:'member_add',created:now,rev:2,detail:{member:'c'}},
  ]}
  open('/projects/pc',[data])
  act(()=>useAppStore.setState(s=>({work:{...s.work,people:[{id:'b',name:'王青'},{id:'c',name:'周然'}]}})))
  fireEvent.click(screen.getByText('添加了成员'))
  const detail = within(screen.getByRole('complementary',{name:'动态详情'}))
  expect(detail.getByText('合并记录 · 2 次')).toBeTruthy()
  expect(detail.getByText('王青')).toBeTruthy()
  expect(detail.getByText('周然')).toBeTruthy()
  fireEvent.click(detail.getByTitle('下一条'))
  expect(detail.getByRole('heading',{name:'更新目标计划'})).toBeTruthy()
  fireEvent.click(detail.getByLabelText('关闭'))
  fireEvent.click(screen.getByRole('button',{name:'视图'}))
  fireEvent.change(screen.getByLabelText('动态分组'),{target:{value:'kind'}})
  fireEvent.click(screen.getByRole('button',{name:'紧凑'}))
  fireEvent.click(screen.getByRole('button',{name:'完成'}))
  fireEvent.click(screen.getByRole('button',{name:'切换到列表'}))
  fireEvent.change(screen.getByLabelText('搜索动态'),{target:{value:'导出'}})
  fireEvent.scroll(document.querySelector('.activity-feed')!,{target:{scrollTop:164}})
  fireEvent.click(screen.getByRole('button',{name:'查看目标计划 · 导出周报'}))
  const plan = screen.getByRole('complementary',{name:'目标计划详情'})
  expect(within(plan).getByRole('heading',{name:'导出周报'})).toBeTruthy()
  fireEvent.click(within(plan).getByLabelText('关闭'))
  expect((screen.getByLabelText('搜索动态') as HTMLInputElement).value).toBe('导出')
  expect(screen.getByRole('button',{name:'切换到时间线'})).toBeTruthy()
  expect(document.querySelector('.activity-feed')?.getAttribute('data-density')).toBe('紧凑')
  expect(document.querySelector('.activity-feed')?.scrollTop).toBe(164)
  expect(document.querySelector('.activity-group h3')?.textContent).toContain('目标计划')
  expect(window.api.workRequest).not.toHaveBeenCalled()
})

it('paginates in both time directions, collapses groups and keeps activity settings separate per project', () => {
  const events = Array.from({length:24},(_,rev)=>({
    actor:'a',rev,op:'finish',created:Date.now() - rev*86400000,detail:{report:'执行报告 '+rev},
  }))
  open('/projects/pc',[{...project,events}])
  const first = () => document.querySelector('.activity-row')?.textContent
  expect(first()).toContain('执行报告 0')
  expect(document.querySelectorAll('.activity-row')).toHaveLength(20)
  fireEvent.click(document.querySelector('.activity-group h3 button')!)
  expect(first()).toContain('执行报告 1')
  fireEvent.click(screen.getByText('查看更早动态'))
  expect(screen.getByText('执行报告 23')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'排序'}))
  fireEvent.click(screen.getByRole('button',{name:'最早在前'}))
  expect(first()).toContain('执行报告 23')
  fireEvent.click(screen.getByRole('button',{name:'视图'}))
  fireEvent.change(screen.getByLabelText('动态分组'),{target:{value:'kind'}})
  fireEvent.scroll(document.querySelector('.activity-feed')!)
  fireEvent.click(screen.getByRole('button',{name:'完成'}))
  expect(document.querySelector('.activity-group h3 small')?.textContent).toBe('20 / 24 条')
  fireEvent.click(screen.getByText('查看更多动态'))
  expect(document.querySelector('.activity-group h3 small')?.textContent).toBe('24 条')
  expect(document.querySelectorAll('.activity-row')).toHaveLength(24)
  fireEvent.click(screen.getByRole('button',{name:'切换到列表'}))
  cleanup()
  open('/projects/other',[{...project,id:'other',events:[]}])
  expect(screen.getByText('还没有项目动态')).toBeTruthy()
  expect(screen.getByRole('button',{name:'切换到列表'})).toBeTruthy()
})

it('keeps all pending tasks accessible, filters without affecting events, and removes actions for archived projects', () => {
  const data = {...project,tasks:[
    {id:'unplanned',title:'未排期任务',status:'doing',assignee:'a'},
    {id:'late',title:'逾期任务',status:'todo',due:'2000-01-01',assignee:'b'},
    {id:'review',title:'检查交付',status:'review',due:'2039-01-01',assignee:'a'},
    {id:'done',title:'已交付',status:'done',assignee:'a'},
    {id:'cancel',title:'取消项',status:'cancelled',assignee:'a'},
  ]}
  open('/projects/pc',[data])
  expect(screen.getByRole('button',{name:'查看任务'}).textContent).toContain('已完成 1 / 4')
  const list = () => Array.from(document.querySelectorAll('.activity-task'),b=>b.getAttribute('title'))
  expect(list()).toEqual(['逾期任务','检查交付','未排期任务'])
  fireEvent.click(screen.getByLabelText('我负责的'))
  expect(list()).toEqual(['检查交付','未排期任务'])
  fireEvent.click(screen.getByRole('button',{name:/^待验收/}))
  expect(list()).toEqual(['检查交付'])
  expect(screen.getByText('创建项目')).toBeTruthy()
  act(()=>useAppStore.setState(s=>({work:{...s.work,error:'离线',projects:[{...data,phase:'archived'}]}})))
  expect(screen.getByText(/暂时无法获取最新动态/)).toBeTruthy()
  expect(screen.queryByRole('region',{name:'待办任务'})).toBeNull()
  expect(screen.getByText('创建项目')).toBeTruthy()
})
