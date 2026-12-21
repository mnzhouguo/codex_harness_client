/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { ConversationTurnList } from '../src/renderer/src/components/conversation/ConversationTurnList'

describe('ConversationTurnList', () => {
  it('shows L1 activity summary and hides L2 until opened', async () => {
    render(
      <ConversationTurnList
        running={false}
        messages={[
          { id: 'u1', kind: 'userText', text: '列目录', paths: [], running: false },
          {
            id: 'c1',
            kind: 'command',
            title: 'Get-ChildItem',
            text: 'marker_for_codex_live_test.txt',
            paths: [],
            running: false,
          },
          {
            id: 'a1',
            kind: 'assistantText',
            text: '看到了 marker_for_codex_live_test.txt',
            paths: [],
            running: false,
            phase: 'final_answer',
          },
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
