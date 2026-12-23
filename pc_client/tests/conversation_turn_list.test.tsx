/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { createTimelineItem } from '../src/shared/models/message'
import { ConversationTurnList } from '../src/renderer/src/components/conversation/ConversationTurnList'

describe('ConversationTurnList', () => {
  afterEach(cleanup)

  it('shows one progress entry for the whole answer and reveals ordered notes on demand', async () => {
    render(
      <ConversationTurnList
        running={false}
        messages={[
          createTimelineItem({
            id: 't1',
            paths: [],
            running: false,
            kind: 'assistantText',
            text: '检查配置',
            phase: 'commentary',
          }),
          createTimelineItem({ id: 'c1', paths: [], running: false, kind: 'command', title: 'dir', text: 'result' }),
          createTimelineItem({
            id: 't2',
            paths: [],
            running: false,
            kind: 'assistantText',
            text: '核对结果',
            phase: 'commentary',
          }),
          createTimelineItem({
            id: 'a1',
            paths: [],
            running: false,
            kind: 'assistantText',
            text: '已整理',
            phase: 'final_answer',
            elapsedSeconds: 12,
          }),
        ]}
      />,
    )
    expect(screen.getByText('已整理')).toBeTruthy()
    expect(screen.queryByText('检查配置')).toBeNull()
    await userEvent.click(screen.getByText('已完成 12s'))
    expect(screen.getByText('检查配置')).toBeTruthy()
    expect(screen.getByText('dir')).toBeTruthy()
    expect(screen.getByText('核对结果')).toBeTruthy()
  })

  it('shows L1 activity summary and hides L2 until opened', async () => {
    render(
      <ConversationTurnList
        running={false}
        messages={[
          createTimelineItem({ id: 'u1', kind: 'userText', text: '列目录', paths: [], running: false }),
          createTimelineItem({
            id: 'c1',
            kind: 'command',
            title: 'Get-ChildItem',
            text: 'marker_for_codex_live_test.txt',
            paths: [],
            running: false,
          }),
          createTimelineItem({
            id: 'a1',
            kind: 'assistantText',
            text: '看到了 marker_for_codex_live_test.txt',
            paths: [],
            running: false,
            phase: 'final_answer',
          }),
        ]}
      />,
    )
    expect(screen.getByText('执行了 1 个命令')).toBeTruthy()
    expect(screen.queryByText('Get-ChildItem')).toBeNull()
    expect(screen.queryByText(/powershell/i)).toBeNull()
    await userEvent.click(screen.getByText('执行了 1 个命令'))
    expect(screen.getByText('Get-ChildItem')).toBeTruthy()
  })
})
