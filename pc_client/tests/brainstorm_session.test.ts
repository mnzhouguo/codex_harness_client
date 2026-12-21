import { describe, expect, it } from 'vitest'
import { parseMinutesJson } from '../src/main/brainstorm_codex_summarizer'
import type { BrainstormSession } from '../src/shared/models/brainstorm_session'

describe('brainstorm_session', () => {
  it('parses minutes json into session fields', () => {
    const parsed = parseMinutesJson(
      JSON.stringify({
        minutesMd: '# 纪要',
        todos: [{ title: '跟进风扇' }],
      }),
    )
    const session: BrainstormSession = {
      id: 'b1',
      title: '巡检讨论',
      transcript: '原文',
      minutesMd: parsed.minutesMd,
      todos: parsed.todos,
      updatedAt: new Date().toISOString(),
    }
    expect(session.minutesMd).toContain('纪要')
    expect(session.todos[0]?.title).toBe('跟进风扇')
  })
})
