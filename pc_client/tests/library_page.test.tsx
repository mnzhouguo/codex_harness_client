/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LibraryPage } from '../src/renderer/src/components/library/LibraryPage'
import { useAppStore } from '../src/renderer/src/stores/app_store'
import { assetKey } from '../src/shared/models/library'
import type { Conversation } from '../src/shared/models/conversation'

const button = (name: string) => screen.getByRole('button', { name })
const file = { id: 'doc', kind: 'file' as const, updatedAt: 1, size: 5 }
beforeEach(() => {
  const outputs = Array.from({ length: 6 }, (_, i) => ({
    conversation: 'chat',
    path: 'file' + i,
    name: i === 5 ? '汇总.csv' : i + '.md',
    updatedAt: 10 - i,
  }))
  vi.stubGlobal('api', { libraryOutputs: async () => outputs })
  useAppStore.setState({
    work: {
      me: 'a',
      projects: [
        { id: 'team', title: '协作', owner: 'b', assets: [{ ...file, name: '共享.md' }] },
        { id: 'own', title: '自建', owner: 'a', assets: [{ ...file, name: '项目.md' }] },
      ],
    },
    conversations: [{ id: 'chat', title: '生成报表' } as Conversation],
    personal: {
      assets: [{ ...file, name: '私有.md' }],
      assetStatus: '本机副本',
      favorites: [assetKey('own', 'doc')],
      visits: { [assetKey(null, 'doc')]: 10 },
    },
  })
  render(
    <MemoryRouter>
      <LibraryPage />
    </MemoryRouter>,
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

it('separates recent, shared and starred files and respects project permissions', async () => {
  expect(await screen.findByText('私有.md')).toBeTruthy()
  fireEvent.click(button('与我共享'))
  expect(button('共享.md')).toBeTruthy()
  expect(screen.queryByText('项目.md')).toBeNull()
  expect(screen.queryByText('私有.md')).toBeNull()
  fireEvent.click(button('我的收藏'))
  expect(button('项目.md')).toBeTruthy()
  fireEvent.click(button('团队资料'))
  const project = screen.getByLabelText('选择项目')
  fireEvent.change(project, { target: { value: 'team' } })
  expect(screen.queryByText('新建')).toBeNull()
  fireEvent.change(project, { target: { value: 'own' } })
  expect(button('新建')).toBeTruthy()
  expect(screen.queryByText('共享.md')).toBeNull()
})

it('expands task results and searches and filters the entire conversation', async () => {
  fireEvent.click(button('来自任务'))
  await screen.findByText('生成报表')
  expect(screen.queryByText('汇总.csv')).toBeNull()
  fireEvent.click(button('查看更多 (1)'))
  expect(screen.getByText('汇总.csv')).toBeTruthy()
  fireEvent.click(button('生成报表'))
  expect(screen.queryByText('汇总.csv')).toBeNull()
  fireEvent.change(screen.getByPlaceholderText('搜索任务文件'), { target: { value: '汇总' } })
  expect(screen.getByText('汇总.csv')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('文件类型'), { target: { value: 'Markdown' } })
  expect(within(screen.getByRole('main')).getByText('没有匹配的文件')).toBeTruthy()
})
