/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Project, Task } from '../src/shared/models/project'
import { TaskList } from '../src/renderer/src/components/work/TaskList'
import { DialogHost } from '../src/renderer/src/components/AppDialog'
import { useAppStore } from '../src/renderer/src/stores/app_store'

const task: Task = { id: 't', assignee: 'a', rev: 0, title: '完成联调', plan: 'x', days: 3,
  status: 'doing', priority: 'high', description: '核对华东区域报价', criteria: '交付报告', dependencies: ['dep'] }
const project: Project = { id: 'p', title: '订单', canManage: true, members: ['a', 'b'],
  plans: [{id: 'x', title: '一期', stage: 'doing'}],
  tasks: [{...task, due: '2000-01-01'}, {...task, id: 'dep', title: '字段清单', status: 'done', dependencies: []}] }
const button = (name: string) => screen.getByRole('button', { name })
const renderList = (p?: Project) => render(<MemoryRouter><TaskList project={p}/><DialogHost/></MemoryRouter>)

beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
  vi.stubGlobal('api', { workList: vi.fn(), workRequest: vi.fn() })
  useAppStore.setState({ work: { me: 'a', projects: [project], people: [{id:'a',name:'李四'}, {id:'b',name:'张三'}] } })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAppStore.setState({ work: useAppStore.getInitialState().work, conversations: [] })
})

it('opens unfinished work by default and keeps view, selection and scroll for this project only', () => {
  const root = renderList(project)
  expect(screen.queryByText('字段清单')).toBeNull()
  fireEvent.change(screen.getByLabelText('搜索项目任务'), {target:{value:'华东'}})
  fireEvent.click(button('截止日期'))
  fireEvent.click(button('完成联调'))
  const scroller = document.querySelector('.tasks-scroll')!
  fireEvent.scroll(scroller, {target:{scrollTop:160}})
  root.unmount()
  const second = renderList({...project, id:'other'})
  expect((screen.getByLabelText('搜索项目任务') as HTMLInputElement).value).toBe('')
  second.unmount()
  renderList(project)
  expect((screen.getByLabelText('搜索项目任务') as HTMLInputElement).value).toBe('华东')
  expect(document.querySelector('.tasks-scroll')?.scrollTop).toBe(160)
  expect(button('完成联调').closest('tr')?.getAttribute('aria-current')).toBe('true')
  expect(screen.getByText('截止日期').closest('th')?.getAttribute('aria-sort')).toBe('ascending')
})

it('keeps owner, dependencies and revision on rejected edits, and asks before cancellation', async () => {
  vi.mocked(window.api.workRequest).mockRejectedValue(Error('保存失败'))
  renderList(project)
  fireEvent.click(button('修改负责人 · 李四'))
  fireEvent.change(screen.getByLabelText('搜索成员'), {target:{value:'张三'}})
  fireEvent.click(button('张三'))
  expect(await screen.findByText('保存失败')).toBeTruthy()
  expect(window.api.workRequest).toHaveBeenCalledWith(expect.objectContaining({
    project:'p', rev:0, id:'t', assignee:'b', days:3, due:'2000-01-01', criteria:task.criteria, dependencies:['dep'],
  }))
  expect(button('修改负责人 · 李四')).toBeTruthy()
  fireEvent.click(button('修改状态'))
  expect(screen.queryByRole('button', {name:'已完成'})).toBeNull()
  fireEvent.click(button('已取消'))
  await act(async () => { fireEvent.click(button('取消')) })
  expect(window.api.workRequest).toHaveBeenCalledTimes(1)
})

it('groups personal work by date, separates archived projects and uses the project and task together', async () => {
  const other = {...project, id:'p2', title:'对账', tasks:[{...task, title:'同编号任务', criteria:'二期交付'}]}
  const archive = {...project, id:'p3', phase:'archived', tasks:[{...task, title:'历史任务'}]}
  useAppStore.setState(s => ({work:{...s.work, projects:[project, other, archive]}}))
  await act(async () => { renderList() })
  expect(screen.getByText('已逾期')).toBeTruthy()
  expect(screen.getByText('未设置日期')).toBeTruthy()
  expect(screen.queryByText('历史任务')).toBeNull()
  fireEvent.click(button('同编号任务'))
  const side = screen.getByRole('complementary')
  expect(within(side).getByText('二期交付')).toBeTruthy()
  fireEvent.click(within(side).getByTitle('上一条'))
  expect(within(side).getByText('交付报告')).toBeTruthy()
  fireEvent.click(button('关闭'))
  fireEvent.click(button('任务范围'))
  fireEvent.click(screen.getByText('已归档'))
  expect(button('历史任务')).toBeTruthy()
  expect(screen.queryByRole('button', {name:/修改状态|发起任务对话/})).toBeNull()
})

it('blocks saving missing references until the editor explicitly resolves them', () => {
  const orphan = {...project, members:['b'], tasks:[task]}
  useAppStore.setState(s=>({work:{...s.work, projects:[orphan]}}))
  renderList(orphan)
  fireEvent.click(button('完成联调'))
  fireEvent.click(button('编辑任务'))
  fireEvent.change(screen.getByLabelText('任务名称'), {target:{value:'修订联调'}})
  fireEvent.click(button('保存更改'))
  expect(screen.getByRole('alert').textContent).toContain('原负责人')
  fireEvent.change(screen.getByRole('combobox',{name:'负责人'}), {target:{value:'b'}})
  fireEvent.click(button('保存更改'))
  expect(screen.getByRole('alert').textContent).toContain('前置任务')
  expect(window.api.workRequest).not.toHaveBeenCalled()
})

it('filters multiple priorities together and clears only the requested condition', () => {
  const urgent = { ...task, id:'urgent', title:'紧急联调', priority:'urgent' as const }
  const normal = { ...task, id:'normal', title:'普通联调', priority:'normal' as const }
  renderList({ ...project, tasks:[task, urgent, normal] })
  fireEvent.click(button('筛选'))
  const rank = within(screen.getByRole('group', {name:'按优先级筛选'}))
  fireEvent.click(rank.getByText('紧急'))
  fireEvent.click(rank.getByText('高'))
  fireEvent.click(button('完成'))
  expect(button('紧急联调')).toBeTruthy()
  expect(button('完成联调')).toBeTruthy()
  expect(screen.queryByText('普通联调')).toBeNull()
  fireEvent.click(screen.getByText('优先级 · 紧急、高'))
  expect(button('普通联调')).toBeTruthy()
})

it('remembers column order, visibility and grouping after a new session and isolates project preferences', () => {
  const root = renderList(project)
  fireEvent.click(button('视图'))
  fireEvent.change(screen.getByLabelText('列表分组'), { target:{value:'assignee'} })
  fireEvent.click(button('上移优先级'))
  fireEvent.click(screen.getByLabelText('截止日期'))
  fireEvent.click(button('完成'))
  root.unmount()
  sessionStorage.clear()
  const other = renderList({...project,id:'other'})
  expect(button('截止日期')).toBeTruthy()
  other.unmount()
  renderList(project)
  expect(screen.queryByRole('button',{name:'截止日期'})).toBeNull()
  const headers = screen.getAllByRole('columnheader').map(th => th.textContent)
  expect(headers.indexOf('优先级')).toBeLessThan(headers.indexOf('状态'))
  fireEvent.click(button('李四 1'))
  expect(screen.queryByText('完成联调')).toBeNull()
  fireEvent.click(button('视图'))
  fireEvent.click(button('恢复默认布局'))
  fireEvent.click(button('完成'))
  expect(button('截止日期')).toBeTruthy()
  expect(button('完成联调')).toBeTruthy()
})

it('keeps the original board lane after a rejected drop and never writes invalid transitions', async () => {
  vi.mocked(window.api.workRequest).mockRejectedValue(Error('任务已变化'))
  renderList(project)
  fireEvent.click(button('切换到看板'))
  const card = button('完成联调').closest('article')!
  const transfer = {dataTransfer:{setData:vi.fn()}}
  const lane = (key: string) => document.querySelector('[data-lane="' + key + '"]')!
  fireEvent.dragStart(card,transfer)
  fireEvent.drop(lane('done'),transfer)
  expect(window.api.workRequest).not.toHaveBeenCalled()
  fireEvent.dragStart(card,transfer)
  fireEvent.dragOver(lane('review'),transfer)
  fireEvent.drop(lane('review'),transfer)
  expect(await screen.findByText('任务已变化')).toBeTruthy()
  expect(window.api.workRequest).toHaveBeenCalledWith(expect.objectContaining({status:'review',rev:0,id:'t'}))
  expect(lane('doing').contains(button('完成联调'))).toBe(true)
})

it('checks common transitions and preserves only failed rows for retry during batch saves', async () => {
  const second = {...task, id:'second', title:'二次联调', status:'todo'}
  const workflow = {...task, id:'flow', title:'只读步骤', rev:undefined}
  renderList({...project, tasks:[task,second,workflow]})
  expect(screen.queryByLabelText('选择任务 · 只读步骤')).toBeNull()
  fireEvent.click(screen.getByLabelText('全选可编辑任务'))
  fireEvent.click(button('批量修改状态'))
  const choices = within(screen.getByRole('group',{name:'批量修改状态'}))
  expect(choices.queryByText('待验收')).toBeNull()
  fireEvent.click(choices.getByText('已取消'))
  await act(async () => { fireEvent.click(button('取消')) })
  expect(window.api.workRequest).not.toHaveBeenCalled()
  vi.mocked(window.api.workRequest).mockResolvedValueOnce({id:'t'}).mockRejectedValueOnce(Error('版本冲突'))
  window.api.getState = vi.fn().mockResolvedValue(useAppStore.getState())
  fireEvent.click(button('批量修改优先级'))
  fireEvent.click(within(screen.getByRole('group',{name:'批量修改优先级'})).getByText('紧急'))
  await act(async () => { fireEvent.click(button('确认修改')) })
  expect(screen.getByRole('alert').textContent).toContain('二次联调 · 版本冲突')
  expect(window.api.workRequest).toHaveBeenCalledTimes(2)
  expect((screen.getByLabelText('选择任务 · 完成联调') as HTMLInputElement).checked).toBe(false)
  expect((screen.getByLabelText('选择任务 · 二次联调') as HTMLInputElement).checked).toBe(true)
})

it('creates from personal tasks only in a managed project, keeps input on failure, and ignores keys in text fields', async () => {
  const readonly = {...project,id:'other',canManage:false}
  useAppStore.setState(s => ({work:{...s.work,projects:[project,readonly]}}))
  vi.mocked(window.api.workRequest).mockRejectedValue(Error('提交失败'))
  await act(async () => {renderList()})
  fireEvent.keyDown(screen.getByLabelText('搜索任务'), {key:'n'})
  expect(screen.queryByLabelText('快捷任务名称')).toBeNull()
  fireEvent.keyDown(document.body, {key:'n'})
  const name = screen.getByLabelText('快捷任务名称') as HTMLInputElement
  fireEvent.change(name,{target:{value:'核对报价'}})
  fireEvent.change(screen.getByLabelText('快捷验收标准'),{target:{value:'报价核对无误'}})
  expect(within(screen.getByLabelText('所属项目')).getAllByRole('option')).toHaveLength(2)
  fireEvent.click(button('创建'))
  expect(await screen.findByText('提交失败')).toBeTruthy()
  expect(name.value).toBe('核对报价')
  expect(window.api.workRequest).toHaveBeenCalledWith(expect.objectContaining({
    op:'save_task',project:'p',title:'核对报价',criteria:'报价核对无误',assignee:'a',plan:'x',status:'todo',days:1,
  }))
})

it('limits history, final replies and output links to conversations for the exact project and task', async () => {
  const chat = (id: string, projectId: string, taskId: string) => ({
    id, title:'记录' + id, updatedAt:'2026-12-30', environment:{project:{projectId,taskId}},
    messages:[{kind:'userText',text:'需求'}, {kind:'assistantText',text:'交付回复' + id,createdAt:'2026-12-30'},
      {kind:'assistantText',phase:'commentary',text:'临时说明'}],
  })
  const conversations = [chat('A','p','t'),chat('B','p','dep'),chat('C','other','t'),{...chat('D','p','t'),messages:[]}]
  const state = useAppStore.getState()
  useAppStore.setState({conversations:conversations as unknown as typeof state.conversations})
  window.api.libraryOutputs = vi.fn().mockResolvedValue(conversations.map(c => ({
    conversation:c.id, name:c.id+'.txt', path:c.id+'.txt', updatedAt:1000,
  })))
  window.api.selectConversation = vi.fn().mockResolvedValue(useAppStore.getState())
  window.api.openFile = vi.fn().mockResolvedValue(useAppStore.getState())
  renderList(project)
  fireEvent.click(button('完成联调'))
  fireEvent.click(screen.getByText('对话记录'))
  expect(screen.getByText('记录A')).toBeTruthy()
  expect(screen.queryByText(/记录[BCD]/)).toBeNull()
  expect(window.api.libraryOutputs).not.toHaveBeenCalled()
  fireEvent.click(button('交付结果'))
  expect(await screen.findByText('A.txt')).toBeTruthy()
  expect(screen.queryByText(/[BCD]\.txt|临时说明/)).toBeNull()
  expect(screen.getByText('交付回复A')).toBeTruthy()
  await act(async () => {fireEvent.click(screen.getByText('A.txt'))})
  expect(window.api.selectConversation).toHaveBeenCalledWith('A')
  expect(window.api.openFile).toHaveBeenCalledWith('A','A.txt')
})

it('stops after the in-flight change and leaves the remaining tasks selected', async () => {
  const second = {...task,id:'second',title:'待修改'}
  let finish!: () => void
  vi.mocked(window.api.workRequest).mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({id:'t'})
  }))
  window.api.getState = vi.fn().mockResolvedValue(useAppStore.getState())
  renderList({...project,tasks:[task,second]})
  fireEvent.click(screen.getByLabelText('全选可编辑任务'))
  fireEvent.click(button('批量修改优先级'))
  fireEvent.click(within(screen.getByRole('group',{name:'批量修改优先级'})).getByText('紧急'))
  await act(async () => {fireEvent.click(button('确认修改'))})
  fireEvent.click(button('停止后续提交'))
  await act(async () => {finish()})
  expect(window.api.workRequest).toHaveBeenCalledTimes(1)
  expect(screen.getByText('已更新 1 条任务，1 条未提交')).toBeTruthy()
  expect((screen.getByLabelText('选择任务 · 待修改') as HTMLInputElement).checked).toBe(true)
})
