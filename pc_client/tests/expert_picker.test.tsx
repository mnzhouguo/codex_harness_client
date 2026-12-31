/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ExpertPicker } from '../src/renderer/src/components/conversation/ExpertPicker'
import { useAppStore } from '../src/renderer/src/stores/app_store'
import { directoryDefaults } from '../src/shared/models/local_workspace'
import type { Conversation } from '../src/shared/models/conversation'

const chat: Conversation = {
  id: 'chat', title: '测试', updatedAt: '', messages: [], ownerId: 'me', workspaceId: 1,
  origin: '', threadId: null, engine: 'codex',
  environment: {
    cwd: '', model: '', providerId: '', knowledgeBaseLabel: '', expertSkillRoots: [], expertEmployeeId: 'a',
    project: { projectId: 'p', projectTitle: '交付', taskId: 'task', expertIds: ['a', 'b'], skillIds: [], connectorIds: [] },
  },
}

function open() {
  const saveSettings = vi.fn().mockResolvedValue({})
  vi.stubGlobal('api', { saveSettings })
  useAppStore.setState({
    work: { agents: [
      { id: 'a', role: '交付专家', responsibility: '核对验收标准' },
      { id: 'b', role: '开发专家', skills: ['ArkTS', '界面开发'] },
      { id: 'c', role: '未授权专家', responsibility: '核对验收标准' },
    ] },
    localWorkspace: { configured: true, suggestedRoot: '', overrides: {}, paths: directoryDefaults('/tmp', {}),
      items: [{ kind: 'experts', name: '我方审校', enabled: true, revision: '1' },
        { kind: 'experts', name: '已停用', enabled: false, revision: '2' }] },
  })
  render(<ExpertPicker chat={chat} skillCount={2} close={vi.fn()} />)
  return { saveSettings, search: screen.getByLabelText('搜索专家') }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

it('按职责和擅长领域搜索授权专家，显示当前选择，输入法确认不切换', () => {
  const { search, saveSettings } = open()
  fireEvent.change(search, { target: { value: '验收' } })
  expect(screen.getByRole('button', { name: '交付专家', pressed: true })).toBeTruthy()
  expect(screen.queryByText('未授权专家')).toBeNull()
  fireEvent.change(search, { target: { value: ' arkts ' } })
  expect(screen.getByText('ArkTS、界面开发')).toBeTruthy()
  fireEvent.keyDown(search, { key: 'Enter', isComposing: true })
  expect(saveSettings).not.toHaveBeenCalled()
  fireEvent.keyDown(search, { key: 'Enter' })
  expect(saveSettings).toHaveBeenCalledWith({ conversationId: 'chat', chatEdit: { expert: 'b', localExpert: undefined } })
})

it('无匹配时回车不修改当前选择，清空后可选本机专家', () => {
  const { search, saveSettings } = open()
  fireEvent.change(search, { target: { value: '已停用' } })
  expect(screen.getByRole('status').textContent).toBe('没有匹配的专家')
  fireEvent.keyDown(search, { key: 'Enter' })
  expect(saveSettings).not.toHaveBeenCalled()
  fireEvent.keyDown(search, { key: 'Escape' })
  fireEvent.click(screen.getByText('我方审校'))
  expect(saveSettings).toHaveBeenCalledWith({ conversationId: 'chat', chatEdit: { expert: '', localExpert: '我方审校' } })
})
