import { describe, expect, it } from 'vitest'
import { buildDeveloperInstructions } from '../src/core/developer_instructions'

describe('developer_instructions', () => {
  it('no expert returns null', () => {
    expect(buildDeveloperInstructions({ protocol: 'proto' })).toBeNull()
  })

  it('expert persona is injected with thin protocol only', () => {
    const text = buildDeveloperInstructions({
      expertSystemPrompt: '你是测试专家。',
      protocol: 'document-edit 协议',
    })
    expect(text).toContain('你是测试专家。')
    expect(text).toContain('document-edit')
    expect(text).not.toContain('企业轻办公中的通用助手')
  })
})
