/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { AppSideNav } from '../src/renderer/src/components/shell/AppSideNav'
import { GlobalSearch } from '../src/renderer/src/components/shell/GlobalSearch'
import { AppShell } from '../src/renderer/src/components/shell/AppShell'
import { openNewConversation, useAppStore } from '../src/renderer/src/stores/app_store'
import type { Conversation } from '../src/shared/models/conversation'
import { createTimelineItem } from '../src/shared/models/message'

const chat: Conversation = {
  id: 'draft', title: '待发送', updatedAt: new Date().toISOString(), messages: [],
  ownerId: 'me', workspaceId: 1, origin: '', threadId: null, engine: 'codex',
  environment: { cwd: '/work', providerId: '', model: '', expertSkillRoots: [], knowledgeBaseLabel: '' },
}
const project = { projectId: 'p', projectTitle: '项目甲', expertIds: [], skillIds: [], connectorIds: [] }
const sent = createTimelineItem({ id: 'm', kind: 'userText', paths: ['报告.pdf'] })

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

it('shows progress in both lists and keeps prompts visible instead of marking them complete', () => {
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  const saveSettings = vi.fn().mockResolvedValue({})
  vi.stubGlobal('api', { saveSettings })
  useAppStore.setState({
    conversations: [{ ...chat, messages: [sent] }], activeId: chat.id,
    groups: [{ name: '本地目录', path: '/work' }], runStates: { draft: '执行中' },
  })
  const { container } = render(<MemoryRouter><AppShell>{null}</AppShell></MemoryRouter>)
  expect(screen.getAllByRole('img', { name: '执行中' })).toHaveLength(2)
  expect(container.querySelectorAll('.recent-status svg')).toHaveLength(2)
  act(() => useAppStore.setState({ runStates: { draft: '下轮已排队' } }))
  expect(screen.getAllByRole('img', { name: '执行中，下轮已排队' })).toHaveLength(2)
  for (const stage of ['待审批', '待回答', '等待工作目录']) {
    act(() => useAppStore.setState({ runStates: { draft: stage } }))
    expect(screen.getAllByText(stage)).toHaveLength(2)
    expect(container.querySelector('.recent-status')).toBeNull()
  }
  act(() => useAppStore.setState({ runStates: {}, conversations: [{ ...chat, messages: [sent], unreadRunId: 'r' }] }))
  expect(container.querySelectorAll('.recent-time')).toHaveLength(2)
  expect(saveSettings).toHaveBeenCalledExactlyOnceWith({ conversationId: chat.id, readRunId: 'r' })
})

it('keeps background completions unread until the corresponding chat is visible and focused', async () => {
  const done = { ...chat, messages: [sent], unreadRunId: 'r' }
  useAppStore.setState({
    conversations: [done, { ...done, id: 'other', title: '另一条', unreadRunId: 'r2' }],
    groups: [{ name: '本地目录', path: '/work' }], activeId: chat.id,
  })
  const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
  const saveSettings = vi.fn().mockResolvedValue({})
  vi.stubGlobal('api', { saveSettings, selectConversation: async (activeId: string) => ({ activeId }) })
  render(
    <MemoryRouter initialEntries={['/projects']}>
      <AppShell>{null}</AppShell>
    </MemoryRouter>,
  )
  expect(screen.getAllByRole('img', { name: '已完成，未读' })).toHaveLength(4)
  await act(async () => { fireEvent.click(screen.getAllByText('另一条')[1]) })
  fireEvent.focus(window)
  expect(saveSettings).not.toHaveBeenCalled()
  expect(screen.getAllByRole('img', { name: '已完成，未读' })).toHaveLength(4)
  focus.mockReturnValue(true)
  fireEvent.focus(window)
  expect(saveSettings).toHaveBeenCalledExactlyOnceWith({ conversationId: 'other', readRunId: 'r2' })
  expect(screen.getAllByRole('img', { name: '已完成，未读' })).toHaveLength(2)
})

it('shows a chat in recent and grouped history on the first user message, including a file-only turn', () => {
  useAppStore.setState({
    conversations: [chat], activeId: chat.id, groups: [{ name: '本地目录', path: '/work' }],
    drafts: { draft: { text: '还没发', files: ['报告.pdf'], error: '' } },
  })
  render(<MemoryRouter><AppSideNav filter="最近" /></MemoryRouter>)
  expect(screen.getByText('暂无对话')).toBeTruthy()
  expect(screen.queryByText('分组')).toBeNull()
  expect(screen.queryByText(chat.title)).toBeNull()
  act(() => useAppStore.setState({ conversations: [{ ...chat, messages: [sent] }] }))
  expect(screen.getAllByText(chat.title)).toHaveLength(2)
  expect(screen.getByText('本地目录')).toBeTruthy()
  expect(screen.queryByText('暂无对话')).toBeNull()
})

it('shows distinct project chat titles and highlights only the clicked history entry', async () => {
  const base = { ...chat, title: project.projectTitle, environment: { ...chat.environment, project } }
  useAppStore.setState({
    conversations: [
      { ...base, messages: [{ ...sent, text: '检查构建日志' }] },
      { ...base, id: 'file', messages: [sent] },
      { ...base, id: 'custom', title: '验收记录', messages: [sent] },
    ],
    activeId: chat.id, work: { projects: [{ id: 'p', title: project.projectTitle }] },
  })
  vi.stubGlobal('api', { selectConversation: async (activeId: string) => ({ activeId }) })
  const { container } = render(<MemoryRouter><AppSideNav filter="最近" /></MemoryRouter>)
  const rows = container.querySelectorAll('.recent-row')
  const titles = ['检查构建日志', '报告.pdf', '验收记录']
  const labels = container.querySelectorAll<HTMLElement>('.recent-title')
  expect(Array.from(labels, el => el.textContent)).toEqual([...titles, ...titles])
  expect(container.querySelector('.recent-title[title]')).toBeNull()
  for (const index of [3, 0, 4, 1]) {
    await act(async () => { fireEvent.click(rows[index]) })
    expect([...container.querySelectorAll('.recent-row.selected')]).toEqual([rows[index]])
  }
})

it('previews only the hovered entry, skips tool output and leaves unread state intact', () => {
  vi.useFakeTimers()
  const reply = createTimelineItem({ id: 'a', kind: 'assistantText', text: '## 核对结果\n**已完成** [报告](report.pdf)' })
  const status = createTimelineItem({ id: 's', kind: 'status', text: '任务状态' })
  const history = { ...chat, title: project.projectTitle, unreadRunId: 'run', messages: [sent, reply, status],
    environment: { ...chat.environment, cwd: 'D:\\code\\client\\', project } }
  useAppStore.setState({ conversations: [history], work: { projects: [{ id: 'p', title: project.projectTitle }] } })
  const { container } = render(<MemoryRouter><AppSideNav filter="最近" /></MemoryRouter>)
  const rows = container.querySelectorAll('.recent-row')
  const wait = () => act(() => { vi.advanceTimersByTime(300) })
  fireEvent.mouseEnter(rows[0])
  expect(screen.queryByRole('tooltip')).toBeNull()
  fireEvent.mouseLeave(rows[0])
  wait()
  expect(screen.queryByRole('tooltip')).toBeNull()
  for (const row of rows) {
    fireEvent.mouseEnter(row)
    wait()
    const card = screen.getByRole('tooltip')
    expect(container.querySelector('[aria-describedby="' + card.id + '"]')).toBe(row)
    expect(card.querySelector('strong')?.textContent).toBe('报告.pdf')
    expect(card.querySelector('p')?.textContent).toBe('核对结果 已完成 报告')
    expect(card.querySelector('footer')?.textContent).toBe('项目甲本地client')
    expect(screen.getAllByRole('img', { name: '已完成，未读' })).toHaveLength(2)
    fireEvent.mouseLeave(row)
    expect(screen.queryByRole('tooltip')).toBeNull()
  }
  expect(useAppStore.getState().activeId).toBeNull()
})

it('expands an automatic title and shows the latest question while a reply is pending', () => {
  vi.useFakeTimers()
  const text = '帮我看长沙未来一周的天气，做成可视的方式'
  const messages = [{ ...sent, text }, createTimelineItem({ id: 'a', kind: 'assistantText', text: '上一次答复' }),
    createTimelineItem({ id: 'q', kind: 'userText', text: '给出出行建议' })]
  useAppStore.setState({ conversations: [{ ...chat, title: text.slice(0, 18) + '…', messages }],
    groups: [{ name: '本地目录', path: '/work' }] })
  const { container } = render(<MemoryRouter><AppSideNav filter="最近" /></MemoryRouter>)
  fireEvent.mouseEnter(container.querySelector('.recent-row')!)
  act(() => { vi.advanceTimersByTime(300) })
  const card = within(screen.getByRole('tooltip'))
  expect(card.getByText(text)).toBeTruthy()
  expect(card.getByText('给出出行建议')).toBeTruthy()
  expect(card.getByText('本地目录')).toBeTruthy()
  fireEvent.scroll(container.querySelector('.recent-list')!)
  expect(screen.queryByRole('tooltip')).toBeNull()
})

it('excludes empty and status-only conversations from filters, project groups and search', () => {
  const pending = { ...chat, pinned: true, environment: { ...chat.environment, project } }
  useAppStore.setState({
    conversations: [pending, { ...pending, id: 'archived', archived: true },
      { ...pending, id: 'status', messages: [createTimelineItem({ id: 's', kind: 'status' })] }],
    runStates: { draft: '正在准备' }, work: { projects: [{ id: 'p', title: project.projectTitle }] },
  })
  const view = (filter: string) => <MemoryRouter><AppSideNav filter={filter} /></MemoryRouter>
  const { rerender } = render(view('最近'))
  for (const filter of ['最近', '已归档', '已置顶', '执行中']) {
    rerender(view(filter))
    expect(screen.queryByText(chat.title)).toBeNull()
    expect(screen.queryByText(project.projectTitle)).toBeNull()
  }
  rerender(<MemoryRouter><GlobalSearch close={() => {}} /></MemoryRouter>)
  fireEvent.change(screen.getByLabelText('搜索关键词'), { target: { value: chat.title } })
  expect(within(screen.getByRole('dialog')).getByText('没有匹配的结果')).toBeTruthy()
})

it('resumes only an unsent draft from the same project and task', async () => {
  const task = { ...chat, environment: { ...chat.environment, project: { ...project, taskId: 't' } } }
  useAppStore.setState({ conversations: [task], drafts: { draft: { text: '复核', files: [], error: '' } } })
  const createConversation = vi.fn().mockResolvedValue({})
  const selectConversation = vi.fn().mockResolvedValue({})
  vi.stubGlobal('api', { createConversation, selectConversation })
  await openNewConversation()
  await openNewConversation('p')
  await openNewConversation('p', 'other')
  await openNewConversation('p', 't')
  useAppStore.setState({ conversations: [{ ...task, messages: [sent] }] })
  await openNewConversation('p', 't')
  expect(selectConversation).toHaveBeenCalledExactlyOnceWith(task.id)
  expect(createConversation).toHaveBeenCalledTimes(4)
})
