/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MarkdownBody } from '../src/renderer/src/components/conversation/MarkdownBody'

describe('MarkdownBody', () => {
  it('labels completed and pending checklist items in model replies', () => {
    render(<MarkdownBody text={'- [x] 横屏\n- [ ] 竖屏'} />)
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
})
