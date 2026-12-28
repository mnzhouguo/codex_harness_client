/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { LoginPage } from '../src/renderer/src/pages/LoginPage'
import { useAppStore } from '../src/renderer/src/stores/app_store'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

function submit(getState: () => Promise<unknown>) {
  vi.stubGlobal('api', { workRequest: vi.fn().mockResolvedValue({}), getState })
  useAppStore.setState({ cloudBaseUrl: 'https://team.example' })
  render(<LoginPage />)
  fireEvent.click(screen.getByRole('button', { name: '登录' }))
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.queryByLabelText('团队服务地址')).toBeNull()
  expect(screen.getByRole('dialog').querySelectorAll('input')).toHaveLength(2)
  fireEvent.change(dialog.getByLabelText('用户名'), { target: { value: 'example' } })
  fireEvent.change(dialog.getByLabelText('密码'), { target: { value: 'test-password' } })
  fireEvent.click(dialog.getByRole('button', { name: '登录' }))
}

it('loads the full employee snapshot when login succeeds without a state event', async () => {
  const snapshot = { work: { me: 'employee', account: { name: 'example' } }, activeId: 'chat-1' }
  submit(async () => snapshot)
  await waitFor(() => expect(useAppStore.getState()).toMatchObject(snapshot))
})

it('shows a recoverable error instead of silently staying on the login form', async () => {
  submit(async () => ({ work: {} }))
  expect(await screen.findByText('登录状态未同步，请重新登录')).toBeTruthy()
})

it('does not overwrite a newer session event with a late login snapshot', async () => {
  submit(async () => {
    useAppStore.setState({ work: { error: '登录已失效' } })
    return { work: { account: { name: 'example' } } }
  })
  await waitFor(() => expect(useAppStore.getState().work).toEqual({ error: '登录已失效' }))
})
