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
    expect(blocks.map((b) => b.kind)).toEqual(['user', 'answer'])
    const lead = blocks[1].leadingActivity!
    expect(lead.label).toBe('编辑了 2 个文件，执行了 1 个命令，搜索了网络')
    expect(lead.lines.map((l) => l.kind)).toEqual(['assistantText', 'command', 'command', 'fileChange'])
  })

  it('collapses interleaved progress without crossing users or errors', () => {
    const step = (id: string) =>
      createTimelineItem({ id, kind: 'assistantText', phase: 'commentary', text: id })
    const cmd = (id: string) => createTimelineItem({ id, kind: 'command', title: id })
    const blocks = projectConversationSurface([
      step('a'),
      cmd('1'),
      step('b'),
      createTimelineItem({ id: 's', kind: 'status', text: '已停止' }),
      cmd('2'),
      createTimelineItem({ id: 'u', kind: 'userText' }),
      cmd('3'),
      step('c'),
      cmd('4'),
      step('d'),
      createTimelineItem({ id: 'answer', kind: 'assistantText' }),
    ])
    expect(blocks.map((b) => b.kind)).toEqual([
      'activity',
      'commentary',
      'status',
      'activity',
      'user',
      'answer',
    ])
    expect(blocks[1].item?.text).toBe('b')
    expect(blocks[5].leadingActivity?.lines.map((l) => l.label)).toEqual(['3', 'c', '4', 'd'])
  })

  it('does not show phantom activity for reasoning alone', () => {
    expect(projectConversationSurface([createTimelineItem({ id: 'r', kind: 'reasoning' })])).toEqual([])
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
