import { describe, expect, it } from 'vitest'
import { createTimelineItem } from '../src/shared/models/message'
import { activityLineLabel, commandText, projectConversationSurface, summarizeActivity } from '../src/core/conversation_surface'

const note = (id: string) => createTimelineItem({ id, kind: 'assistantText', phase: 'commentary', text: id })
const cmd = (id: string) => createTimelineItem({ id, kind: 'command', title: id })

describe('conversation_surface', () => {
  it('groups consecutive commands in place and keeps progress visible after the final answer', () => {
    const blocks = projectConversationSurface([
      createTimelineItem({ id: 'u', kind: 'userText' }),
      note('查找资料'),
      cmd('a'),
      createTimelineItem({ id: 'r', kind: 'reasoning', text: 'hidden' }),
      cmd('b'),
      note('核对结果'),
      cmd('c'),
      createTimelineItem({ id: 'answer', kind: 'assistantText', phase: 'final_answer' }),
    ])
    expect(blocks.map(b => b.kind)).toEqual(['user', 'commentary', 'activity', 'commentary', 'activity', 'answer'])
    expect(blocks[2]).toMatchObject({ type: 'command', items: [{ id: 'a' }, { id: 'b' }] })
    expect(blocks[4]).toMatchObject({ type: 'command', items: [{ id: 'c' }] })
  })

  it('separates searches, edits, errors and turns while counting the actual files', () => {
    const blocks = projectConversationSurface([
      cmd('rg search'),
      cmd('搜索 · 天气'),
      createTimelineItem({ id: 'file', kind: 'fileChange', paths: ['a.txt', 'b.txt'] }),
      cmd('check'),
      createTimelineItem({ id: 's', kind: 'status', text: '已停止' }),
      cmd('dir'),
      createTimelineItem({ id: 'next', kind: 'userText' }),
      { ...cmd('ls'), running: true },
    ])
    expect(blocks.map(b => b.kind === 'activity' ? summarizeActivity(b) : b.kind)).toEqual([
      '已运行1 条命令', '搜索了网络', '编辑了 2 个文件', '已运行1 条命令',
      'status', '已运行1 条命令', 'user', '正在运行1 条命令',
    ])
  })

  it('omits reasoning and never infers a failure from the command string', () => {
    expect(projectConversationSurface([createTimelineItem({ id: 'r', kind: 'reasoning' })])).toEqual([])
    expect(activityLineLabel(cmd('echo 失败'), 'command')).toBe('已运行 echo 失败')
    expect(activityLineLabel({ ...cmd('dir'), commandStatus: 'failed' }, 'command')).toBe('命令执行失败（dir）')
    expect(activityLineLabel({ ...cmd('dir'), elapsedSeconds: 2 }, 'command')).toBe('已在 2s 内运行 dir')
  })

  it('removes the PowerShell wrapper and keeps long commands available in full', () => {
    const inner = 'Invoke-RestMethod https://example.com/' + 'x'.repeat(100)
    expect(commandText('powershell.exe -NoProfile -Command "' + inner + '"')).toBe(inner)
    expect(commandText('"C:\\Program Files\\PowerShell\\pwsh.exe" -Command \'Get-Content sample.txt\'')).toBe('Get-Content sample.txt')
    expect(commandText('echo "a  b"')).toBe('echo "a  b"')
  })
})
