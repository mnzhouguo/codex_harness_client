/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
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
      <Routes>
        <Route path="/projects" element={<WorkProjectsHome />} />
        <Route path="/projects/:id" element={<WorkProjectWorkspace />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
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
  useAppStore.setState({ work: useAppStore.getInitialState().work })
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

it('keeps project access and plan progress consistent from directory to board', () => {
  open('/projects')
  expect(screen.getByRole('button', { name: '新建项目' }).hasAttribute('disabled')).toBe(true)
  fireEvent.click(screen.getByText('1 / 2'))
  expect(Array.from(document.querySelectorAll('.project-tabs button span'), (el) => el.textContent)).toEqual([
    '动态',
    '计划',
    '任务',
    '资产',
  ])
  expect(screen.getByText('创建项目')).toBeTruthy()
  expect(screen.getByText('已完成 1 / 2')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '查看计划' }))
  expect(screen.getByText('导出周报').closest('section')?.dataset.stage).toBe('doing')
  expect(screen.getByText('汇总任务').closest('section')?.dataset.stage).toBe('done')
  expect(screen.queryByRole('complementary')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '项目配置' }))
  expect(screen.getByRole('complementary')).toBeTruthy()
})

it('shows only the project grants even when the employee has other catalog entries', () => {
  open('/projects/pc', [{ ...project, skills: ['s'], connectors: ['c'], experts: [{ id: 'e' }] }])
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
  open('/projects/pc', [{ ...project, plans: [] }])
  expect(screen.getByText('已完成 0 / 2')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '查看计划' }))
  expect(screen.getByRole('region', { name: '计划' }).textContent).toContain('生成周报')
  fireEvent.click(screen.getByRole('button', { name: /^任务/ }))
  expect(screen.getByRole('heading', { name: '项目任务' })).toBeTruthy()
  expect(screen.getByText('周报可导出')).toBeTruthy()
})

it('does not expose a project via a direct link after membership ends', () => {
  open('/projects/pc?task=mine', [])
  expect(screen.getByText('暂时无法查看项目')).toBeTruthy()
  expect(screen.queryByText('生成周报')).toBeNull()
})

it('opens a linked task and only offers a task conversation for its assignee', async () => {
  open('/projects/pc?task=mine')
  expect(screen.getByText('生成周报').closest('article')?.getAttribute('aria-current')).toBe('true')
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
