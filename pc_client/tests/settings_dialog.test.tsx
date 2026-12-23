/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { defaultProviders } from '../src/core/llm_providers'
import { SettingsDialog } from '../src/renderer/src/components/settings/SettingsDialog'
import { useAppStore } from '../src/renderer/src/stores/app_store'

function open() {
  const saveSettings = vi.fn().mockResolvedValue({ doubaoAsrApiKey: '••••••••' })
  vi.stubGlobal('api', { saveSettings, detectCodexBinary: vi.fn(), workList: vi.fn().mockResolvedValue({}) })
  useAppStore.setState({
    settingsOpen: true,
    activeProviderId: 'talkweb',
    llmProviders: defaultProviders(),
    modelCatalog: ['talkweb-model'],
  })
  render(<SettingsDialog />)
  return saveSettings
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

it('detects the host build without saving or clearing a draft on failure', async () => {
  const save = open()
  const path = 'E:/workspace/codex_harness/codex-rs/target/release/codex.exe'
  vi.mocked(window.api.detectCodexBinary).mockResolvedValueOnce(path).mockResolvedValueOnce('')
  click('工程与运行时')
  click('探测构建产物')
  await screen.findByDisplayValue(path)
  click('探测构建产物')
  await screen.findByText(/未找到自编译/)
  expect(screen.getByDisplayValue(path)).toBeTruthy()
  expect(save).not.toHaveBeenCalled()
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
  click('工程与运行时')
  expect(screen.getByDisplayValue('draft')).toBeTruthy()
  click('保存')
  await screen.findByText('已保存')
  expect(save.mock.calls[1][0]).toMatchObject({ codexHomePath: 'draft', reloadRuntime: false })
  expect(save.mock.calls[1][0]).not.toHaveProperty('doubaoAsrApiKey')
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
  fireEvent.change(screen.getByPlaceholderText('NAR_API_KEY'), { target: { value: 'draft' } })
  click('工程与运行时')
  click('模型配置')
  click('DeepSeek')
  expect(screen.getByDisplayValue('https://api.deepseek.com')).toBeTruthy()
  expect((screen.getByPlaceholderText('DEEPSEEK_API_KEY') as HTMLInputElement).value).toBe('')
  click('获取可用模型')
  expect(screen.queryByText('talkweb-model')).toBeNull()
  expect(screen.getByText('deepseek-flash')).toBeTruthy()
  fireEvent.keyDown(screen.getByRole('button', { name: '获取可用模型' }), { key: 'Escape' })
  expect(screen.queryByText('deepseek-flash')).toBeNull()
  expect(screen.getByRole('dialog', { name: '设置' })).toBeTruthy()
  click('Talkweb · 当前')
  expect(screen.getByDisplayValue('draft')).toBeTruthy()
})
