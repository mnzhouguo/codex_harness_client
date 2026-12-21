import { describe, expect, it } from 'vitest'
import { createTimelineItem } from '../src/shared/models/message'
import { projectConversationSurface, shortCommandLabel } from '../src/core/conversation_surface'

describe('conversation_surface', () => {
  it('tools before final answer attach under the answer block', () => {
    const blocks = projectConversationSurface([
      createTimelineItem({ id: 'u1', kind: 'userText', text: '查天气' }),
      createTimelineItem({ id: 'c1', kind: 'assistantText', text: '我先查一下', phase: 'commentary' }),
      createTimelineItem({ id: 'r1', kind: 'reasoning', text: 'need network' }),
      createTimelineItem({ id: 'cmd1', kind: 'command', title: 'curl weather', text: '{}' }),
      createTimelineItem({ id: 'cmd2', kind: 'command', title: '搜索 · changsha', text: 'hits' }),
      createTimelineItem({ id: 'f1', kind: 'fileChange', title: '文件变更', paths: ['a.txt', 'b.txt'] }),
      createTimelineItem({ id: 'a1', kind: 'assistantText', text: '明天有雪', phase: 'final_answer' }),
    ])
    expect(blocks.map((b) => b.kind)).toEqual(['user', 'commentary', 'answer'])
    const lead = blocks[2].leadingActivity!
    expect(lead.label).toBe('编辑了 2 个文件，执行了 1 个命令，搜索了网络')
    expect(lead.lines.map((l) => l.kind)).toEqual(['command', 'command', 'fileChange'])
  })

  it('orphan tools become a standalone activity block', () => {
    const blocks = projectConversationSurface([
      createTimelineItem({ id: 'cmd1', kind: 'command', title: 'ls', text: 'a', running: true }),
    ])
    expect(blocks[0].kind).toBe('activity')
    expect(blocks[0].activity!.label).toBe('执行了 1 个命令')
    expect(blocks[0].activity!.running).toBe(true)
  })

  it('strips powershell wrapper from short labels', () => {
    const label = shortCommandLabel('powershell.exe -NoProfile -Command "Invoke-RestMethod https://x"')
    expect(label).toContain('Invoke-RestMethod')
    expect(label).not.toContain('powershell.exe')
  })
})
