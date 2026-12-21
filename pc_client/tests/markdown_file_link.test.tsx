/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MarkdownBody } from '../src/renderer/src/components/conversation/MarkdownBody'

describe('MarkdownBody file links', () => {
  it('renders an output file as a clickable file link', () => {
    render(<MarkdownBody text="完整路径：`长沙7天天气预报.md`" />)
    const link = screen.getByRole('button', { name: '长沙7天天气预报.md' })
    expect(link.className).toContain('file-link')
  })
})
