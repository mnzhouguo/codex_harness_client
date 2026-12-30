/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { AppSideNav } from '../src/renderer/src/components/shell/AppSideNav'
import { GlobalSearch } from '../src/renderer/src/components/shell/GlobalSearch'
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
  vi.unstubAllGlobals()
  useAppStore.setState(useAppStore.getInitialState(), true)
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
  expect(Array.from(labels, el => el.title)).toEqual([...titles, ...titles])
  for (const index of [3, 0, 4, 1]) {
    await act(async () => { fireEvent.click(rows[index]) })
    expect([...container.querySelectorAll('.recent-row.selected')]).toEqual([rows[index]])
  }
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
