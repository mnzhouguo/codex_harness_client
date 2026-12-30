/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ConnectorPicker } from '../src/renderer/src/components/conversation/ConnectorPicker'
import { useAppStore } from '../src/renderer/src/stores/app_store'
import type { Conversation } from '../src/shared/models/conversation'

const draft = { id: 'draft', ownerId: 'member', environment: {}, messages: [] } as unknown as Conversation
const bound = { ...draft, environment: { ...draft.environment, project: {
  projectId: 'p', projectTitle: '研发', expertIds: [], connectorIds: ['graph'], skillIds: [],
} } }
const saveSettings = vi.fn()

beforeEach(() => {
  saveSettings.mockReset().mockResolvedValue({})
  vi.stubGlobal('api', { saveSettings })
  useAppStore.setState({ activeId: draft.id, turnRunning: false, cloudBaseUrl: 'https://workspace.test', work: {
    me: draft.ownerId,
    projects: [
      { id: 'p', title: '研发', members: [draft.ownerId], connectors: ['graph'] },
      { id: 'q', title: '交付', members: [draft.ownerId], connectors: ['graph'] },
      { id: 'old', title: '旧项目', phase: 'archived', members: [draft.ownerId], connectors: ['graph'] },
    ],
    catalog: { skills: {}, connectors: {
      graph: { kind: 'mcp', name: '本体', ready: true, revision: 1, autoEnable: true },
      other: { kind: 'mcp', name: '未授权', ready: true, revision: 2 },
    } },
  } })
})

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('filters a shared connector by its authorized project before the first message', async () => {
  render(<ConnectorPicker chat={draft} close={() => {}} />)
  expect(screen.getAllByRole('button', { name: /连接本体/ })).toHaveLength(2)
  expect(screen.queryByText('未授权')).toBeNull()
  const search = screen.getByRole('textbox', { name: '搜索连接器' })
  fireEvent.change(search, { target: { value: '无匹配' } })
  expect(screen.getByRole('status').textContent).toContain('没有匹配')
  expect(screen.getByRole('link', { name: '管理连接器' }).getAttribute('href')).toBe('https://workspace.test/agent/connectors')
  fireEvent.change(search, { target: { value: '交付' } })
  fireEvent.click(screen.getByRole('button', { name: '连接本体 · 交付' }))
  expect(saveSettings).toHaveBeenCalledWith({ conversationId: 'draft', connector: 'graph', enabled: true, connectorProject: 'q' })
  await screen.findByText('研发')
})

it('uses conversation switches, with manual overrides and a lock during turns', () => {
  const { rerender } = render(<ConnectorPicker chat={bound} close={() => {}} />)
  expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true')
  rerender(<ConnectorPicker chat={{ ...bound, connectorChoices: { graph: false } }} close={() => {}} />)
  expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false')
  act(() => useAppStore.setState({ turnRunning: true }))
  fireEvent.click(screen.getByRole('button', { name: '恢复默认 · 本体' }))
  fireEvent.click(screen.getByRole('switch'))
  expect(saveSettings).not.toHaveBeenCalled()
})
