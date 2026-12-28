import { describe, expect, it } from 'vitest'
import { buildAdditionalContext } from '../src/core/additional_context_builder'

describe('additional_context_builder', () => {
  it('describes native reply formats only for interactive conversations', () => {
    expect(buildAdditionalContext({}).reply_format).toBeUndefined()
    expect(buildAdditionalContext({ interactiveReply: true }).reply_format).toEqual({
      kind: 'application', value: expect.stringMatching(/瀑布图.*状态筛选.*json.*mermaid.*calc/),
    })
  })

  it('forbids application name and kb_snippet', () => {
    expect(() =>
      buildAdditionalContext({
        untrustedSnippets: [{ key: 'kb_snippet_1', value: 'x' }],
      }),
    ).toThrow()
    const ctx = buildAdditionalContext({ knowledgeBaseLabel: '库A' })
    expect(ctx.knowledge_base).toEqual({ kind: 'application', value: '库A' })
    expect(ctx.open_document).toBeUndefined()
  })
})
