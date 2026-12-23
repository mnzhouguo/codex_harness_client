/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { WorkProjectWorkspace } from '../src/renderer/src/components/work/WorkProjectWorkspace'
import { WorkProjectsHome } from '../src/renderer/src/components/work/WorkProjectsHome'
import { DocumentOutline, pageList } from '../src/renderer/src/components/delivery/DocumentOutline'
import AssetMarkdown from '../src/renderer/src/components/work/AssetMarkdown'
import { useAppStore } from '../src/renderer/src/stores/app_store'

const project = {
  id: 'pc',
  title: '应用适配',
  planItems: [
    { id: '1', status: 'doing', title: '横屏布局' },
    { id: '2', status: 'done', title: '竖屏布局' },
  ],
  tasks: [
    { id: 'mine', status: 'doing', title: '调试布局', assignee: 'a' },
    { id: 'other', status: 'pending', title: '测试', assignee: 'b' },
  ],
  assets: [
    { id: 'v1', name: '纪要', kind: 'file', mime: 'text/markdown', updatedAt: 1760000000000 },
    { id: 'v2', name: '纪要', kind: 'file', mime: 'text/markdown', updatedAt: 1760003600000 },
  ],
}

function open(path: string) {
  useAppStore.setState({ work: { me: 'a', projects: [project] } })
  vi.stubGlobal('api', {
    workList: vi.fn(),
    workRequest: vi.fn().mockResolvedValue({ version: 1, data: '' }),
    createConversation: vi.fn().mockRejectedValue(new Error('离线')),
  })
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/projects" element={<WorkProjectsHome />} />
        <Route path="/projects/:id" element={<WorkProjectWorkspace />} />
      </Routes>
    </MemoryRouter>,
  )
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAppStore.setState({ work: useAppStore.getInitialState().work })
})

it('keeps project access and plan progress consistent from directory to board', () => {
  open('/projects')
  expect(screen.getByRole('button', { name: '新建项目' }).hasAttribute('disabled')).toBe(true)
  fireEvent.click(screen.getByText('1 / 2'))
  expect(screen.getByText('已完成 1 / 2')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '查看计划' }))
  expect(screen.getByText('横屏布局').closest('section')?.dataset.stage).toBe('doing')
  expect(screen.getByText('竖屏布局').closest('section')?.dataset.stage).toBe('done')
  expect(screen.queryByRole('complementary')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '项目配置' }))
  expect(screen.getByRole('complementary')).toBeTruthy()
})

it('opens a linked task and only offers a task conversation for its assignee', async () => {
  open('/projects/pc?task=mine')
  expect(screen.getByText('调试布局').closest('article')?.getAttribute('aria-current')).toBe('true')
  expect(screen.getByText('测试')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '发起任务对话' }))
  expect(window.api.createConversation).toHaveBeenCalledWith('pc', 'mine')
  expect((await screen.findByRole('alert')).textContent).toBe('离线')
})

it('distinguishes assets with the same name by their update time', async () => {
  open('/projects/pc')
  fireEvent.click(screen.getByRole('button', { name: /资产/ }))
  const body = await screen.findByRole('textbox', { name: 'Markdown 正文' }, { timeout: 5000 })
  expect(body.getAttribute('contenteditable')).toBe('false')
  expect(screen.queryByRole('toolbar', { name: '文档格式' })).toBeNull()
  const dates = Array.from(document.querySelectorAll('.asset-tree time'), (el) => el.textContent)
  expect(new Set(dates).size).toBe(2)
})

it('renders editable Markdown in one pane without changing the original on load', async () => {
  const change = vi.fn()
  const text = '# 验收清单\n\n| 场景 | 状态 |\n| --- | --- |\n| 横屏 | 通过 |'
  render(<AssetMarkdown text={text} editable autoFocus={false} onChange={change} />)
  const body = await screen.findByRole('textbox', { name: 'Markdown 正文' })
  expect(body.getAttribute('contenteditable')).toBe('true')
  expect(body.querySelector('h1')?.textContent).toBe('验收清单')
  expect(body.querySelector('td')?.textContent).toBe('横屏')
  expect(screen.getByRole('toolbar', { name: '文档格式' })).toBeTruthy()
  expect(change).not.toHaveBeenCalled()
})

it('keeps a page directory navigable after collapsing and reopening it', () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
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
