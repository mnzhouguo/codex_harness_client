/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MarkdownBody } from '../src/renderer/src/components/conversation/MarkdownBody'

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

  it('routes local Windows Word links to preview and leaves web links alone', () => {
    render(
      <MarkdownBody text="[报告](D:/项目/报告.docx) [附件](file:///D:/项目/附件%201.docx) [外部](https://example.com/a.docx)" />,
    )
    expect(screen.getByRole('button', { name: '报告' }).title).toBe('D:/项目/报告.docx')
    expect(screen.getByRole('button', { name: '附件' }).title).toBe('D:/项目/附件 1.docx')
    expect(screen.getByRole('link', { name: '外部' }).getAttribute('href')).toBe('https://example.com/a.docx')
  })
})
