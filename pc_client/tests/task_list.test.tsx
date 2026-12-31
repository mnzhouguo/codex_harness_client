/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Project, Task } from '../src/shared/models/project'
import type { Conversation } from '../src/shared/models/conversation'
import { execution, taskBrief } from '../src/renderer/src/components/work/taskExecution'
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
  useAppStore.setState({ work: useAppStore.getInitialState().work, conversations: [], runStates:{}, drafts:{} })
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

function taskChat(id:string, projectId = 'p') {
  return {id, title:id, environment:{project:{projectId,taskId:'t'}}, updatedAt:'2026-12-30',
    messages:[{kind:'userText',text:'核对'}, {kind:'assistantText',text:'联调通过',createdAt:'2026-12-30'}]} as Conversation
}

it('prioritizes pending approvals over newer AI turns within the same project and filters without changing task status',async () => {
  useAppStore.setState({conversations:[taskChat('new'),{...taskChat('pending'),updatedAt:'2026-12-01'},taskChat('other','elsewhere')],
    runStates:{new:'执行中',pending:'待审批',other:'待回答'}})
  window.api.selectConversation = vi.fn().mockResolvedValue(useAppStore.getState())
  renderList(project)
  fireEvent.click(button('筛选'))
  fireEvent.change(screen.getByLabelText('按AI 进度筛选'),{target:{value:'待审批'}})
  fireEvent.click(button('完成'))
  expect(screen.queryByText('字段清单')).toBeNull()
  expect(screen.getByText('执行中')).toBeTruthy()
  await act(async () => {fireEvent.click(button('AI 待审批 · 前往处理'))})
  expect(window.api.selectConversation).toHaveBeenCalledWith('pending')
  expect(window.api.workRequest).not.toHaveBeenCalled()
})

it('keeps earlier replies separate from failed, stopped and draft turns and includes pending dependencies in the brief',() => {
  const chat = taskChat('one')
  expect(execution(chat)?.label).toBe('已有回复')
  const status = (text:string,phase='') => execution({...chat,messages:[...chat.messages,{kind:'status',text,phase}]} as Conversation)
  expect(status('服务拒绝请求','failed')).toMatchObject({label:'执行失败',note:'服务拒绝请求'})
  expect(status('已停止')?.label).toBe('已停止')
  expect(execution({...chat,messages:[]})).toBeUndefined()
  expect(execution({...chat,messages:[]},undefined,true)?.label).toBe('有草稿')
  expect(taskBrief(project,task)).not.toContain('前置任务')
  expect(taskBrief(project,{...task,dependencies:['missing']})).toContain('前置任务')
})

it('shows task discussions and replies, keeps AI quotations private until sent and retries with the same nonce',async () => {
  const messages = [
    {id:1,body:'完成联调 需要确认',refs:[{kind:'task',id:'t',start:0,end:4}]},
    {id:2,body:'回复关联消息',reply:1},
    {id:3,body:'无关计划',refs:[{kind:'plan',id:'t',start:0,end:4}]},
    {id:4,body:'已撤回回复',reply:1,recalled:1},
  ].map(m => ({sender:'b',created:1,revision:1,...m}))
  const people = [{id:'a',name:'li'}, {id:'b',name:'zhang1',fullName:'张三'}, {id:'c',name:'zhang2',fullName:'张三'}]
  useAppStore.setState(s=>({work:{...s.work,roomProtocol:2,people},conversations:[taskChat('one')]}))
  window.api.libraryOutputs = vi.fn().mockResolvedValue([])
  const send = vi.fn().mockRejectedValueOnce(Error('发送失败')).mockResolvedValue({})
  window.api.workRequest = vi.fn(async body => body.op === 'room_history'
    ? {items:messages,firstId:1,cursor:4} : send(body))
  const file = {kind:'file' as const,name:'清单',updatedAt:1,size:1,mime:'text/plain'}
  renderList({...project,members:['a','b','c'],assets:[
    {...file,id:'doc1'},{...file,id:'doc2',parent:'dir'},{...file,id:'dir',kind:'folder',name:'项目交付'},
  ]})
  fireEvent.click(button('完成联调'))
  fireEvent.click(button('交付结果'))
  fireEvent.click(await screen.findByText('引用回复到讨论'))
  expect(await screen.findByText('回复关联消息')).toBeTruthy()
  expect(screen.queryByText(/无关计划|已撤回回复/)).toBeNull()
  expect(send).not.toHaveBeenCalled()
  expect((screen.getByLabelText('讨论内容') as HTMLTextAreaElement).value).toBe('联调通过')
  fireEvent.click(screen.getAllByTitle('回复')[0])
  fireEvent.change(screen.getByLabelText('提醒成员'),{target:{value:'b'}})
  expect(screen.getByRole('option',{name:'清单 · 项目交付'})).toBeTruthy()
  fireEvent.change(screen.getByLabelText('引用项目文档'),{target:{value:'doc2'}})
  fireEvent.click(button('任务信息'))
  fireEvent.click(button('团队讨论'))
  await screen.findByText('回复关联消息')
  const input = screen.getByLabelText('讨论内容') as HTMLTextAreaElement
  expect(input.value).toBe('联调通过')
  fireEvent.click(button('发送到项目群'))
  expect(await screen.findByText('发送失败')).toBeTruthy()
  expect(input.value).toBe('联调通过')
  await act(async () => {fireEvent.click(button('发送到项目群'))})
  expect(send.mock.calls[0][0]).toEqual(expect.objectContaining({
    project:'p',op:'room_send',body:'完成联调 @张三（zhang1） 清单\n联调通过',reply:2,nonce:expect.any(String),mentions:['b'],
    refs:[{kind:'task',id:'t',start:0,end:4},{kind:'member',id:'b',start:5,end:16},{kind:'file',id:'doc2',start:17,end:19}],
  }))
  expect(send.mock.calls[1][0]).toEqual(send.mock.calls[0][0])
  expect(input.value).toBe('')
})

it('requires explicit acceptance transitions with the original revision and dependencies',async () => {
  vi.mocked(window.api.workRequest).mockResolvedValue({})
  renderList(project)
  fireEvent.click(button('完成联调'))
  fireEvent.click(button('提交验收'))
  expect(window.api.workRequest).not.toHaveBeenCalled()
  const confirm = within(screen.getByRole('dialog')).getByRole('button',{name:'提交验收'})
  await act(async () => {fireEvent.click(confirm)})
  expect(window.api.workRequest).toHaveBeenCalledWith(expect.objectContaining({
    op:'save_task',project:'p',id:'t',rev:0,status:'review',dependencies:['dep'],
  }))
})
