/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { DialogHost, ask, requestText, notify } from '../src/renderer/src/components/AppDialog'
import { AssetDocument } from '../src/renderer/src/components/work/AssetDocument'

vi.mock('../src/renderer/src/components/work/AssetMarkdown', () => ({
  default: ({ text, onChange }: { text: string; onChange: (v: string) => void }) => (
    <textarea value={text} onChange={(e) => onChange(e.target.value)} />
  ),
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
it('saves the exact draft against the cloud document version', async () => {
  const workRequest = vi
    .fn()
    .mockResolvedValueOnce({ version: 1, data: btoa('original') })
    .mockResolvedValueOnce({ version: 2 })
  vi.stubGlobal('api', { workRequest })
  render(
    <>
      <DialogHost />
      <AssetDocument
        asset={{ id: 'note', name: '纪要.md', kind: 'file', size: 8, updatedAt: 1 }}
        project="test"
        scope="test"
        owner
        initialEdit={false}
      />
    </>,
  )
  const editor = await screen.findByRole('textbox')
  fireEvent.change(editor, { target: { value: 'draft' } })
  await act(async () => {
    click('保存')
  })
  expect(workRequest).toHaveBeenCalledTimes(2)
  expect(workRequest).toHaveBeenLastCalledWith({
    op: 'asset_save',
    project: 'test',
    id: 'note',
    confirm: true,
    text: 'draft',
    version: 1,
  })
})

it('queues dialogs and keeps text input separate from subsequent requests', async () => {
  const input = requestText({ title: '退回整改', action: '退回' })
  const decision = ask({ title: '授权执行？' })
  notify('无法访问')
  render(<DialogHost />)
  fireEvent.change(screen.getByRole('textbox'), { target: { value: ' 测试不通过 ' } })
  click('退回')
  expect(await input).toBe('测试不通过')
  expect(screen.queryByRole('textbox')).toBeNull()
  click('取消')
  expect(await decision).toBe(false)
  expect(screen.getByText('无法访问')).toBeTruthy()
  click('知道了')
  expect(screen.queryByRole('dialog')).toBeNull()
})
