import { describe, expect, it } from 'vitest'
import { buildAdditionalContext } from '../src/core/additional_context_builder'

describe('additional_context_builder', () => {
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
