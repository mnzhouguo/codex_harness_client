/** @vitest-environment jsdom */
import { cleanup, render, screen, fireEvent, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { localReference, parseCitations } from '../src/core/file_citation'
import { MarkdownBody } from '../src/renderer/src/components/conversation/MarkdownBody'
import { QuotedMessage } from '../src/renderer/src/components/conversation/ReaderLink'
import { Reader } from '../src/renderer/src/components/delivery/Reader'
import { DocumentPreview } from '../src/renderer/src/components/preview/DocumentPreview'
import { formatQuote, readQuotes } from '../src/renderer/src/components/preview/reading'
import { useAppStore } from '../src/renderer/src/stores/app_store'

beforeEach(() => {
  useAppStore.setState({ activeId: 'review' })
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('requestAnimationFrame', () => 1)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

it('keeps local paths, encoded characters and positions separate', () => {
  expect(localReference('https://example.com/file.pdf#page=2')).toBeNull()
  expect(localReference('file:///D:/plan%23A.docx#交付范围')).toMatchObject({ path: 'D:/plan#A.docx', anchor: '交付范围' })
  expect(localReference('a.ts#L4-L6')).toMatchObject({ path: 'a.ts', line: 4, anchor: 'L4-L6' })
  expect(parseCitations('`试点需求.md:12-13`')[0]).toMatchObject({ path: '试点需求.md', line: 12, anchor: 'L12-L13' })
  expect(parseCitations('`演示.pptx#slide=3`')[0]).toMatchObject({ path: '演示.pptx', anchor: 'slide=3' })
})

it('opens the right reading area at a cited page and reopens a sent reference', async () => {
  const openFile = vi.fn().mockResolvedValue({ activeId: 'review', openDocumentPath: '试点.pdf' })
  vi.stubGlobal('api', { openFile })
  render(<MarkdownBody interactive text="[试点报告](试点.pdf#page=2)" />)
  const link = screen.getByRole('button', { name: '试点报告' })
  expect(link.textContent).toContain('PDF 文档 · 第 2 页')
  await userEvent.click(link)
  expect(openFile).toHaveBeenCalledWith('review', '试点.pdf', undefined)
  expect(useAppStore.getState()).toMatchObject({ deliveryVisible: true, reading: { path: '试点.pdf', anchor: 'page=2' } })
  render(<QuotedMessage text={'引用文件「试点.pdf#page=5」\n> 实施范围\n\n核实一下'} />)
  await userEvent.click(screen.getByText('实施范围'))
  expect(useAppStore.getState().reading?.anchor).toBe('page=5')
  expect(screen.getByText('核实一下')).toBeTruthy()
})

it('opens completed snippets without reading or writing files and keeps HTML inert', async () => {
  const openFile = vi.fn()
  vi.stubGlobal('api', { openFile })
  const source = '<h2>原型</h2><script>alert(1)</script><meta http-equiv="refresh" content="0"><a href="https://example.com">text</a>'
  const md = '```html\n' + source
  const { rerender } = render(<MarkdownBody interactive streaming text={md} />)
  expect(screen.queryByLabelText('在右侧查看 HTML 片段')).toBeNull()
  rerender(<MarkdownBody interactive text={md + '\n```'} />)
  await userEvent.click(screen.getByLabelText('在右侧查看 HTML 片段'))
  expect(useAppStore.getState().reading?.snippet).toBe(source)
  expect(openFile).not.toHaveBeenCalled()
  render(<Reader path="消息片段.html" snippet={source} text={source} onQuote={() => {}} />)
  const frame = screen.getByTitle('消息片段.html') as HTMLIFrameElement
  expect(frame.getAttribute('sandbox')).toBe('')
  expect(frame.srcdoc).toContain("default-src 'none'")
  expect(frame.srcdoc).toContain('<h2>原型</h2>')
  expect(frame.srcdoc).not.toMatch(/<script|refresh|href=/)
})

it('collects only selected Markdown paragraphs in the active draft and preserves existing text', async () => {
  useAppStore.getState().editDraft('review', { text: '原来的问题' })
  render(<Reader path="需求.md" text={'# 试点\n\n## 范围\n\n先开华东\n\n## 验收\n\n通过率 98%'} onQuote={() => {}} />)
  const range = document.createRange()
  range.selectNodeContents(screen.getByText('通过率 98%'))
  window.getSelection()!.removeAllRanges()
  window.getSelection()!.addRange(range)
  expect(window.getSelection()!.toString()).toBe('通过率 98%')
  fireEvent(document, new Event('selectionchange'))
  fireEvent.click(await screen.findByText('引用选中内容'))
  const draft = useAppStore.getState().drafts.review
  expect(draft.text).toBe('原来的问题')
  expect(draft.quotes).toEqual(['引用文件「需求.md#验收」\n> 通过率 98%'])
})

it('selects a JSON field by path and adds its value once', async () => {
  const path = '订单.json'
  useAppStore.setState({ reading: { path, anchor: '$.items[0].price' } })
  render(<Reader path={path} text={'{"items":[{"price":24}]}'} onQuote={() => {}} />)
  const view = within(screen.getByLabelText('JSON 响应'))
  expect(view.getByRole('button', { name: /price.*24/ }).getAttribute('aria-pressed')).toBe('true')
  const quote = await screen.findByText('引用选中内容')
  await userEvent.dblClick(quote)
  expect(useAppStore.getState().drafts.review.quotes).toEqual(['引用文件「订单.json#$.items[0].price」\n> $.items[0].price = 24'])
})

it('separates multiple sources from the question, marking long selections as excerpts', () => {
  const a = formatQuote('docs/评审.md', { anchor: '范围', excerpt: '一期\n\n二期' })
  const b = formatQuote('消息片段.ts', {}, 'x'.repeat(2000))
  const { quotes, body } = readQuotes([a, b, '先做哪项？'].join('\n\n'))
  expect(quotes[0]).toMatchObject({ path: 'docs/评审.md', anchor: '范围', excerpt: '一期\n\n二期' })
  expect(quotes[1]).toMatchObject({ snippet: true, excerpt: 'x'.repeat(1600) + '…（节选）' })
  expect(body).toBe('先做哪项？')
})

it('explains legacy Office compatibility', () => {
  render(<DocumentPreview path="方案.ppt" data={new Uint8Array([0xd0, 0xcf])} />)
  expect(screen.getByRole('status').textContent).toContain('PPTX')
})

it('follows page numbers in prose beside file links, preferring explicit destinations', async () => {
  vi.stubGlobal('api', { openFile: vi.fn().mockResolvedValue({ activeId: 'review' }) })
  render(<MarkdownBody interactive text={'| 来源 |\n|---|\n| `客户汇报.pptx` 第 3 页 |\n| [试点报告](报告.pdf) 第 2 页 |\n| [原文](报告.pdf#page=1) 第 9 页 |'} />)
  for (const [name, anchor] of [['客户汇报.pptx', 'slide=3'], ['试点报告', 'page=2'], ['原文', 'page=1']]) {
    await userEvent.click(screen.getByRole('button', { name }))
    expect(useAppStore.getState().reading?.anchor).toBe(anchor)
  }
})
