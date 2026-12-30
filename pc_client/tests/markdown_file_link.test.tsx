/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MarkdownBody } from '../src/renderer/src/components/conversation/MarkdownBody'
import { useAppStore } from '../src/renderer/src/stores/app_store'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

describe('MarkdownBody', () => {
  it('labels completed and pending checklist items in model replies', () => {
    render(<MarkdownBody text={'- [x] 起草\n- [ ] 复核'} />)
    expect(screen.getByRole('img', { name: '已勾选' })).toBeTruthy()
    expect(screen.getByRole('img', { name: '未勾选' })).toBeTruthy()
  })

  it('distinguishes a Word delivery from inline references', () => {
    const { container } = render(
      <MarkdownBody text={'[说明书.DOCX](说明书.DOCX)\n\n请核对 [附录.docx](附录.docx) 中的配置。'} />,
    )
    expect(container.querySelectorAll('.single-link .word-link')).toHaveLength(1)
    expect(screen.getByRole('button', { name: '说明书.DOCX' }).textContent).toContain('Word 文档')
    expect(screen.getByRole('button', { name: '附录.docx' })).toBeTruthy()
  })

  it('renders an output file as a clickable file link', () => {
    render(<MarkdownBody text="完整路径：`长沙7天天气预报.md`" />)
    const link = screen.getByRole('button', { name: '长沙7天天气预报.md' })
    expect(link.className).toContain('file-link')
  })

  it('keeps local Word links in preview and opens web sources in the system browser', () => {
    const openWebLink = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('api', { openWebLink })
    render(
      <MarkdownBody text="[报告](D:/项目/报告.docx) [附件](file:///D:/项目/附件%201.docx) [外部](https://example.com/a.docx)" />,
    )
    expect(screen.getByRole('button', { name: '报告' }).title).toBe('D:/项目/报告.docx')
    expect(screen.getByRole('button', { name: '附件' }).title).toBe('D:/项目/附件 1.docx')
    const link = screen.getByRole('link', { name: '外部' })
    expect(link.getAttribute('href')).toBe('https://example.com/a.docx')
    expect(fireEvent.click(link)).toBe(false)
    expect(openWebLink).toHaveBeenCalledWith('https://example.com/a.docx')
  })

  it('shows an inline download only for image downloads and keeps ordinary references in preview', () => {
    useAppStore.setState({ activeId: 'weather' })
    render(<MarkdownBody text={'[下载高清天气预报图](D:/图表/高清.png)\n\n[预报图](charts/查看.png)\n\n[下载报告](report.pdf)'} />)
    expect(screen.getByRole('button', { name: '下载高清天气预报图' }).className).toBe('reply-link')
    expect(screen.getByRole('button', { name: '预报图' }).className).toBe('file-link')
    expect(screen.getByRole('button', { name: '下载报告' }).className).toBe('file-link')
  })

  it('loads local images once as a reply streams and preserves linked thumbnails', async () => {
    useAppStore.setState({ activeId: 'weather' })
    const readFile = vi.fn().mockResolvedValue('YWJj')
    vi.stubGlobal('api', { readFile })
    const text = '![天气](D:/图表/预报.png)\n\n![趋势](file:///D:/图表/气温%201.jpg)'
    const { rerender } = render(<MarkdownBody interactive streaming text={text} />)
    expect((await screen.findByAltText('天气')).getAttribute('src')).toBe('data:image/png;base64,YWJj')
    expect((await screen.findByAltText('趋势')).getAttribute('src')).toBe('data:image/jpeg;base64,YWJj')
    expect(readFile).toHaveBeenCalledWith('weather', 'D:/图表/预报.png', 'base64')
    expect(readFile).toHaveBeenCalledWith('weather', 'D:/图表/气温 1.jpg', 'base64')
    rerender(<MarkdownBody interactive text={text + '\n\n[![缩略图](charts/small.png)](charts/full.png)'} />)
    const image = await screen.findByAltText('缩略图')
    expect(image.closest('button')?.title).toBe('charts/full.png')
    expect(readFile).toHaveBeenCalledTimes(3)
  })

  it('handles missing and corrupt images without reading external sources or other files', async () => {
    useAppStore.setState({ activeId: 'weather' })
    const readFile = vi.fn().mockRejectedValueOnce(new Error('missing')).mockResolvedValue('YWJj')
    vi.stubGlobal('api', { readFile })
    render(<MarkdownBody text={'![缺失](a.png) ![损坏](b.png) ![远程](https://example.com/a.png) ![共享](//server/share/a.png) ![文本](a.txt)'} />)
    expect(await screen.findByText('缺失（图片加载失败）')).toBeTruthy()
    fireEvent.error(await screen.findByAltText('损坏'))
    expect(screen.getByText('损坏（图片加载失败）')).toBeTruthy()
    expect(screen.queryByRole('img')).toBeNull()
    expect(readFile).toHaveBeenCalledTimes(2)
  })
})
