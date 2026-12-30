/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { AppSideNav } from '../src/renderer/src/components/shell/AppSideNav'
import { WorkProjectWorkspace } from '../src/renderer/src/components/work/WorkProjectWorkspace'
import { WorkProjectsHome } from '../src/renderer/src/components/work/WorkProjectsHome'
import { useAppStore } from '../src/renderer/src/stores/app_store'
import type { Project } from '../src/shared/models/project'

const projects: Project[] = [
  { id: 'weekly', title: '项目周报', goal: '汇总进展', plans: [{ id: '1', title: '导出', stage: 'done' }] },
  { id: 'design', title: '设计规范' },
]
const menu = () => screen.getByRole('link', { name: '项目' })
const button = (name: string) => screen.getByRole('button', { name })

function open(me: string) {
  useAppStore.setState({ work: { me, projects }, cloudWorkspaceId: 1 })
  vi.stubGlobal('api', { workList: vi.fn() })
  render(
    <MemoryRouter initialEntries={['/projects']}>
      <AppSideNav filter="最近" />
      <Routes>
        <Route path="/projects" element={<WorkProjectsHome />} />
        <Route path="/projects/:id" element={<WorkProjectWorkspace />} />
        <Route path="/tasks" element={<h1>我的任务</h1>} />
      </Routes>
    </MemoryRouter>,
  )
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAppStore.setState(useAppStore.getInitialState())
})

it('keeps the search and progress across directory views and remembers the view after returning', () => {
  open('a')
  expect(button('列表').getAttribute('aria-pressed')).toBe('true')
  fireEvent.change(screen.getByLabelText('搜索项目'), { target: { value: '周报' } })
  fireEvent.click(button('卡片'))
  expect(screen.queryByText('设计规范')).toBeNull()
  expect(screen.getByText('汇总进展')).toBeTruthy()
  fireEvent.click(screen.getByText('1 / 1'))
  expect(screen.getByRole('heading', { name: '项目周报' })).toBeTruthy()
  fireEvent.click(menu())
  expect(button('卡片').getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(button('列表'))
  expect(screen.getByText('最近更新')).toBeTruthy()
})

it('opens only the followed project from the menu and allows browsing, replacing and cancelling it', () => {
  open('b')
  fireEvent.click(screen.getByText('项目周报'))
  fireEvent.click(button('关注当前项目'))
  fireEvent.click(button('返回全部项目'))
  expect(screen.getByLabelText('已关注').closest('button')?.textContent).toContain('项目周报')
  fireEvent.click(screen.getByText('设计规范'))
  expect(menu().getAttribute('href')).toBe('/projects/weekly')
  fireEvent.click(button('关注当前项目'))
  fireEvent.click(screen.getByRole('link', { name: '我的任务' }))
  fireEvent.click(menu())
  expect(screen.getByRole('heading', { name: '设计规范' })).toBeTruthy()
  fireEvent.click(button('已关注'))
  fireEvent.click(menu())
  expect(screen.getByRole('heading', { name: '我的项目' })).toBeTruthy()
  expect(screen.queryByLabelText('已关注')).toBeNull()
})

it('scopes both preferences to the employee and workspace and ignores inaccessible projects', () => {
  open('c')
  fireEvent.click(button('卡片'))
  fireEvent.click(screen.getByText('项目周报'))
  fireEvent.click(button('关注当前项目'))
  fireEvent.click(button('返回全部项目'))
  const work = useAppStore.getState().work
  for (const change of [{ work: { ...work, me: 'd' } }, { work, cloudWorkspaceId: 2 }]) {
    act(() => useAppStore.setState(change))
    expect(menu().getAttribute('href')).toBe('/projects')
    expect(button('列表').getAttribute('aria-pressed')).toBe('true')
  }
  act(() => useAppStore.setState({ cloudWorkspaceId: 1 }))
  expect(menu().getAttribute('href')).toBe('/projects/weekly')
  expect(button('卡片').getAttribute('aria-pressed')).toBe('true')
  act(() => useAppStore.setState({ work: { ...work, projects: [projects[1]] } }))
  expect(menu().getAttribute('href')).toBe('/projects')
})
