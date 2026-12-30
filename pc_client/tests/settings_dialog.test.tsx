/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { testProviders } from './fixtures/providers'
import { SettingsDialog } from '../src/renderer/src/components/settings/SettingsDialog'
import { directoryDefaults } from '../src/shared/models/local_workspace'
import { useAppStore } from '../src/renderer/src/stores/app_store'

function open(route = '/', providers = testProviders()) {
  const saveSettings = vi.fn().mockResolvedValue({ doubaoAsrApiKey: '••••••••' })
  vi.stubGlobal('api', { saveSettings, detectCodexBinary: vi.fn(), workList: vi.fn().mockResolvedValue({}), localWorkspace: vi.fn() })
  useAppStore.setState({
    settingsOpen: true,
    activeProviderId: providers[0]?.id ?? '',
    llmProviders: providers,
    modelCatalog: providers.map(p => p.defaultModel).slice(0, 1),
  })
  render(<MemoryRouter initialEntries={[route]}><SettingsDialog /></MemoryRouter>)
  return saveSettings
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

it('separates personal defaults from the selected project and preserves unsaved directory edits', async () => {
  useAppStore.setState({
    workDirectory: 'D:/personal',
    work: { projects: [{ id: 'a', title: '产品' }, { id: 'b', title: '研发' }, { id: 'c', title: '已归档', phase: 'archived' }] },
  })
  const save = open()
  expect(screen.getByText('个人对话')).toBeTruthy()
  expect(screen.getByRole('button', { name: '配置工作空间' }).hasAttribute('disabled')).toBe(true)
  expect(screen.queryByRole('option', { name: '已归档' })).toBeNull()
  expect(window.api.localWorkspace).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('个人默认工作目录'), { target: { value: 'D:/draft' } })
  fireEvent.change(screen.getByLabelText('选择项目'), { target: { value: 'b' } })
  vi.mocked(window.api.localWorkspace).mockResolvedValue({
    configured: true, suggestedRoot: 'D:/project', paths: directoryDefaults('D:/project', {}),
    overrides: { root: 'D:/project' }, items: [], warnings: [], missing: [],
  })
  click('配置工作空间')
  await screen.findByDisplayValue('D:/project')
  expect(window.api.localWorkspace).toHaveBeenCalledWith('b', undefined)
  expect(screen.getByLabelText('项目工作目录')).toBeTruthy()
  click('关闭项目工作空间')
  await screen.findByRole('dialog', { name: '设置' })
  expect(screen.getByDisplayValue('D:/draft')).toBeTruthy()
  expect(save).not.toHaveBeenCalled()
  save.mockResolvedValueOnce({ workDirectory: 'D:/draft' })
  click('保存个人目录')
  await screen.findByText('个人默认工作目录已保存')
  expect(save).toHaveBeenCalledWith({ workDirectory: 'D:/draft' })
  expect(useAppStore.getState().workDirectory).toBe('D:/draft')
})

it('prefers the project being viewed over the first project in the list', () => {
  useAppStore.setState({ work: { projects: [{ id: 'a', title: '产品' }, { id: 'b', title: '研发' }] } })
  open('/projects/b')
  expect((screen.getByLabelText('选择项目') as HTMLSelectElement).value).toBe('b')
})

it('shows a useful empty state and keeps the previous personal directory on error', async () => {
  useAppStore.setState({ workDirectory: 'D:/personal' })
  const save = open()
  expect(screen.getByText(/暂无可配置的项目/)).toBeTruthy()
  save.mockRejectedValueOnce(new Error('路径无效'))
  fireEvent.change(screen.getByLabelText('个人默认工作目录'), { target: { value: 'missing' } })
  click('保存个人目录')
  await screen.findByText('路径无效')
  expect(useAppStore.getState().workDirectory).toBe('D:/personal')
})

it('detects the host build without saving or clearing a draft on failure', async () => {
  const save = open()
  const path = 'E:/workspace/codex_harness/codex-rs/target/release/codex.exe'
  vi.mocked(window.api.detectCodexBinary).mockResolvedValueOnce(path).mockResolvedValueOnce('')
  click('高级设置')
  expect(screen.queryByLabelText('CODEX_HOME')).toBeNull()
  click('引擎路径')
  click('探测构建产物')
  await screen.findByDisplayValue(path)
  click('探测构建产物')
  await screen.findByText(/未找到自编译/)
  expect(screen.getByDisplayValue(path)).toBeTruthy()
  expect(save).not.toHaveBeenCalled()
})

it('detects the installed kernel separately and never submits hidden custom paths', async () => {
  const save = open('/', [])
  const path = 'C:/Codex/codex.exe'
  vi.mocked(window.api.detectCodexBinary).mockResolvedValue(path)
  click('高级设置')
  expect(screen.getByRole('button', { name: '自编译' }).getAttribute('aria-pressed')).toBe('true')
  click('引擎路径')
  fireEvent.change(screen.getByLabelText('CODEX_HOME'), { target: { value: 'custom-home' } })
  click('本机 Codex')
  expect((await screen.findByDisplayValue(path) as HTMLInputElement).readOnly).toBe(true)
  expect(window.api.detectCodexBinary).toHaveBeenCalledWith('installed')
  expect(screen.queryByLabelText('CODEX_HOME')).toBeNull()
  expect(save).not.toHaveBeenCalled()
  click('排队')
  expect(screen.getByText(/按 Enter 排队到下一轮/)).toBeTruthy()
  save.mockResolvedValueOnce({ codexKernel: 'installed', runtimeStatus: 'ready', webSearch: false, queueFollowUps: true })
  click('保存并加载')
  await screen.findByText('已保存')
  expect(save).toHaveBeenCalledWith({ codexKernel: 'installed', autoStartRuntime: false, queueFollowUps: true, webSearch: false, reloadRuntime: true })
  click('模型配置')
  expect(screen.getByText(/新对话跟随本机 Codex/)).toBeTruthy()
  click('高级设置')
  click('自编译')
  expect(screen.getByDisplayValue('custom-home')).toBeTruthy()
})

it('finds fields across groups, saves only the visible page and preserves other drafts', async () => {
  const save = open()
  expect(screen.queryByText('保存并加载')).toBeNull()
  const search = screen.getByRole('searchbox')
  fireEvent.change(search, { target: { value: 'codex_home' } })
  expect(screen.queryByRole('button', { name: '语音识别' })).toBeNull()
  fireEvent.keyDown(search, { key: 'Enter' })
  fireEvent.change(screen.getByLabelText('CODEX_HOME'), { target: { value: 'draft' } })
  click('语音识别')
  fireEvent.change(screen.getByLabelText('豆包 ASR API Key'), { target: { value: 'test' } })
  click('保存')
  await screen.findByText('已保存')
  expect(save).toHaveBeenCalledWith({ doubaoAsrApiKey: 'test' })
  click('高级设置')
  expect(screen.getByDisplayValue('draft')).toBeTruthy()
  click('保存')
  await screen.findByText('已保存')
  expect(save.mock.calls[1][0]).toMatchObject({ codexHomePath: 'draft', reloadRuntime: false })
  expect(save.mock.calls[1][0]).not.toHaveProperty('doubaoAsrApiKey')
  expect(save.mock.calls[1][0]).not.toHaveProperty('workDirectory')
})

it('keeps the signed-in employee when a settings response contains stale workspace data', async () => {
  const save = open()
  const account = { name: 'employee', admin: false, canCreate: false }
  useAppStore.setState({ work: { account } })
  save.mockResolvedValueOnce({ work: {}, doubaoAsrApiKey: '' })
  click('语音识别')
  click('保存')
  await screen.findByText('已保存')
  expect(useAppStore.getState().work.account).toEqual(account)
})

it('keeps provider drafts separate from the active conversation and each other', () => {
  open()
  click('模型配置')
  fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'draft' } })
  click('高级设置')
  click('模型配置')
  click('BETA')
  expect(screen.getByDisplayValue('https://beta.example/v1')).toBeTruthy()
  expect((screen.getByLabelText('API Key') as HTMLInputElement).value).toBe('')
  click('获取可用模型')
  expect(screen.queryByText('alpha-model')).toBeNull()
  expect(screen.getByText('beta-model')).toBeTruthy()
  fireEvent.keyDown(screen.getByRole('button', { name: '获取可用模型' }), { key: 'Escape' })
  expect(screen.queryByText('beta-model')).toBeNull()
  expect(screen.getByRole('dialog', { name: '设置' })).toBeTruthy()
  click('ALPHA · 当前')
  expect(screen.getByDisplayValue('draft')).toBeTruthy()
})

it('shows the current cloud connection and refreshes projects only on request', async () => {
  useAppStore.setState({ cloudBaseUrl: 'https://team.example', cloudWorkspaceId: 7,
    work: { account: { name: '林晨', workspaceName: '设计团队', admin: false, canCreate: false } } })
  open()
  click('账号与团队')
  expect(screen.queryByText('知识库设置')).toBeNull()
  expect(screen.getByDisplayValue('https://team.example').hasAttribute('readonly')).toBe(true)
  expect(screen.queryByText('更改服务地址')).toBeNull()
  expect(screen.getByText('林晨')).toBeTruthy()
  expect(screen.getByText('设计团队')).toBeTruthy()
  expect(screen.queryByDisplayValue('7')).toBeNull()
  expect(screen.queryByText('工作空间编号')).toBeNull()
  expect(window.api.workList).not.toHaveBeenCalled()
  vi.mocked(window.api.workList).mockRejectedValueOnce(new Error('offline'))
  click('刷新项目')
  await screen.findByText(/项目刷新失败/)
  click('刷新项目')
  await screen.findByText('项目列表已刷新。')
})

it('starts the first model setup without prefilled names, services or model IDs', async () => {
  const save = open('/', [])
  click('模型配置')
  expect(screen.queryByRole('button', { name: '新增' })).toBeNull()
  for (const [label, value] of [['提供商名称', '研发'], ['服务地址', 'https://test.example/v1'],
    ['API Key', 'test-only'], ['默认模型', 'fixture-one']]) {
    const input = screen.getByLabelText(label) as HTMLInputElement
    expect(input.value).toBe('')
    fireEvent.change(input, { target: { value } })
  }
  const [provider] = testProviders()
  save.mockResolvedValueOnce({ llmProviders: [provider], defaultProviderId: provider.id, activeProviderId: provider.id,
    selectedModel: provider.defaultModel, modelCatalog: [] })
  click('保存并设为默认')
  await screen.findByText('已保存并设为默认提供商')
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ activate: true,
    provider: expect.objectContaining({ name: '研发', defaultModel: 'fixture-one' }) }))
})
