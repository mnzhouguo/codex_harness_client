/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { MarkdownBody } from '../src/renderer/src/components/conversation/MarkdownBody'
import { useAppStore } from '../src/renderer/src/stores/app_store'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAppStore.setState({ activeId: null, drafts: {} })
})

it('waits for the closing fence and never treats ordinary code or user messages as diagrams', () => {
  const send = vi.fn()
  const stop = vi.fn()
  vi.stubGlobal(
    'Worker',
    class {
      postMessage = send
      terminate = stop
    },
  )
  const content = 'flowchart LR\n  subgraph A["客户端"],\n  B[网页]\n  end'
  const prefix = '```mermaid\n' + content
  const { rerender } = render(<MarkdownBody interactive streaming text={prefix + '\n'} />)
  expect(screen.getByText('正在生成图表…')).toBeTruthy()
  expect(send).not.toHaveBeenCalled()
  rerender(<MarkdownBody interactive streaming text={prefix + '\n```'} />)
  expect(send).toHaveBeenCalledWith(content.replace('],', ']'))
  rerender(<MarkdownBody interactive text={prefix + '\n```\n\n说明'} />)
  expect(send).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByText('源码'))
  expect(document.querySelector('pre')?.textContent).toBe(content)
  rerender(<MarkdownBody interactive text={'```ts\n' + content + '\n```'} />)
  expect(stop).toHaveBeenCalled()
  expect(screen.getByLabelText('复制代码')).toBeTruthy()
  rerender(<MarkdownBody text={prefix + '\n```'} />)
  expect(screen.queryByLabelText('Mermaid 图表')).toBeNull()
  expect(send).toHaveBeenCalledTimes(1)
})

it('keeps invalid diagrams readable and offers a draft without sending anything', () => {
  vi.stubGlobal(
    'Worker',
    class {
      onmessage?: (e: unknown) => void
      postMessage() {
        this.onmessage?.({ data: { error: '第 2 行附近有语法错误' } })
      }
      terminate() {}
    },
  )
  useAppStore.setState({ activeId: 'chat' })
  const raw = 'flowchart TB\nA[broken'
  render(<MarkdownBody interactive text={'```\n' + raw + '\n```'} />)
  expect(screen.getByRole('status').textContent).toContain('第 2 行')
  expect(document.querySelector('pre')?.textContent).toBe(raw)
  expect(useAppStore.getState().drafts.chat).toBeUndefined()
  fireEvent.click(screen.getByText('请 AI 修复'))
  expect(useAppStore.getState().drafts.chat.text).toContain(raw)
})
