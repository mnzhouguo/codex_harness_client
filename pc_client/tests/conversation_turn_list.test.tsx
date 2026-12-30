/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTimelineItem } from '../src/shared/models/message'
import { ConversationTurnList } from '../src/renderer/src/components/conversation/ConversationTurnList'

const ask = (id: string) => createTimelineItem({ id, kind: 'userText', text: id })
const note = (id: string) => createTimelineItem({ id, kind: 'assistantText', text: id, phase: 'commentary' })
const cmd = (id: string) => createTimelineItem({ id, kind: 'command', title: id, text: '输出 ' + id })
const status = (text: string) => createTimelineItem({ id: text, kind: 'status', text })
const answer = createTimelineItem({ id: 'answer', kind: 'assistantText', text: '已整理', phase: 'final_answer' })

describe('ConversationTurnList', () => {
  afterEach(cleanup)

  it('groups connector calls between commands and keeps real connection errors visible', async () => {
    const call = (name: string) => status('已调用连接器 · 研发体系本体 · ' + name)
    const { container } = render(<ConversationTurnList running={false} messages={[
      call('list_actions'), call('query_objects'), cmd('dir'), call('preview_action'), status('研发体系本体 连接失败'),
    ]} />)
    expect(container.querySelectorAll('.turn-status')).toHaveLength(1)
    expect(screen.getByRole('status').textContent).toContain('研发体系本体 连接失败')
    expect(screen.getByText('已调用连接器 1 次')).toBeTruthy()
    expect(screen.queryByText(/query_objects/)).toBeNull()
    await userEvent.click(screen.getByText('已调用连接器 2 次'))
    expect(screen.getByText('研发体系本体 · query_objects')).toBeTruthy()
    expect(screen.queryByText(/preview_action/)).toBeNull()
  })

  it('shows a concise write result and marks only the matching preview submitted', async () => {
    const id = '7ea2f29f-3f7a-4b40-9417-bb0690fe612a'
    const other = 'cdd82ec6-e72b-47e3-85c8-2326770d6619'
    const preview = (key: string) => status('本体预览 ' + key + '（尚未执行）\n[]')
    const receipt = status('本体写回回执 ' + JSON.stringify({ receipt: id, changes: [{ kind: 'Plan', id: other }] }))
    const { container } = render(<ConversationTurnList running={false} conversationId="c" messages={[
      preview(id), preview(other), ask('确认执行 ' + id), receipt,
    ]} />)
    expect(screen.getAllByText('已提交')).toHaveLength(1)
    expect(screen.getByText('需重新预览')).toBeTruthy()
    expect(container.querySelector('.turn-status, .activity-l3')).toBeNull()
    const summary = screen.getByText('已写入项目 · 1 项计划')
    await userEvent.click(summary)
    expect(container.querySelector('.activity-l3')?.textContent).toContain('"receipt": "' + id + '"')
    await userEvent.click(summary)
    expect(container.querySelector('.activity-l3')).toBeNull()
  })

  it('distinguishes rollback, broken receipts, negative results and mismatched confirmations', () => {
    const { container } = render(<ConversationTurnList running={false} messages={[
      status('事务验证回执 {"rolledBack":true,"verified":true}'),
      status('事务验证回执 {"rolledBack":true,"verified":false}'),
      status('本体写回回执 {"receipt":"b","success":false}'),
      status('本体写回回执 {bad'),
      status('本体写回回执 {"receipt":"a","committed":false}'),
      ask('确认执行 a'), status('本体写回回执 {"receipt":"b"}'),
    ]} />)
    expect(screen.getByText('事务验证通过 · 已回滚 · 未写入业务数据')).toBeTruthy()
    expect(screen.getByText('事务验证未通过 · 已回滚 · 未写入业务数据')).toBeTruthy()
    expect(screen.getByText('项目写入失败')).toBeTruthy()
    expect(screen.getAllByText(/无法确认写入结果/)).toHaveLength(3)
    expect(container.textContent).not.toMatch(/已写入项目|\{bad|"receipt"/)
  })

  it('keeps notes and separately expandable commands in order when the final answer arrives', async () => {
    const messages = [ask('列目录'), note('开始检查'), cmd('dir'), cmd('ls'), note('核对结果'), cmd('pwd')]
    const view = render(<ConversationTurnList running messages={messages} />)
    expect(screen.getByText('开始检查')).toBeTruthy()
    expect(screen.getByText('核对结果')).toBeTruthy()
    expect(screen.queryByText('已运行 dir')).toBeNull()
    await userEvent.click(screen.getByText('已运行2 条命令'))
    view.rerender(<ConversationTurnList running={false} messages={[...messages, answer]} />)
    expect(screen.getByText('已整理')).toBeTruthy()
    expect(screen.getByText('开始检查')).toBeTruthy()
    expect(screen.getByText('已运行 dir')).toBeTruthy()
    expect(screen.queryByText('已运行 pwd')).toBeNull()
    await userEvent.click(screen.getByText('已运行 ls'))
    expect(screen.getByText(/输出 ls/)).toBeTruthy()
    await userEvent.click(screen.getByText('已运行2 条命令'))
    expect(screen.queryByText(/输出 ls/)).toBeNull()
    expect(screen.getByText('已运行1 条命令')).toBeTruthy()
  })

  it('shows local time above the prompt and supports jumping from a preview without leaking another turn', async () => {
    const now = new Date()
    now.setHours(15, 32)
    const first = { ...ask('启动服务'), createdAt: now.toISOString() }
    const second = { ...ask('继续'), bookmarked: true, createdAt: 'invalid' }
    const { container } = render(
      <ConversationTurnList running={false} messages={[first, note('检查中'), answer, second, note('下一轮')]} />,
    )
    expect(screen.getByText('今天 15:32').getAttribute('datetime')).toBe(first.createdAt)
    const mark = screen.getByRole('button', { name: '定位第 1 轮对话' })
    await userEvent.hover(mark)
    expect(container.querySelector('.turn-excerpt')?.textContent).toBe('启动服务已整理')
    const turn = container.querySelector<HTMLElement>('.user-turn')!
    turn.scrollIntoView = vi.fn()
    await userEvent.click(mark)
    expect(turn.scrollIntoView).toHaveBeenCalledWith({ block: 'start' })
    expect(container.querySelector('.turn-preview')).toBeNull()
    await userEvent.keyboard('{ArrowDown}')
    expect(screen.getByTitle('移除书签').getAttribute('aria-pressed')).toBe('true')
    expect(container.querySelector('.turn-excerpt')?.textContent).toBe('继续下一轮')
    await userEvent.keyboard('{Escape}')
    expect(container.querySelector('.turn-preview')).toBeNull()
  })

  it('keeps file diffs accessible alongside commands', async () => {
    const file = createTimelineItem({ id: 'f', kind: 'fileChange', paths: ['dir/readme.md'], text: '+line' })
    render(<ConversationTurnList running={false} messages={[cmd('pwd'), file, answer]} />)
    await userEvent.click(screen.getByText('编辑了 1 个文件'))
    expect(screen.getByText('编辑 readme.md')).toBeTruthy()
    await userEvent.click(screen.getByText('查看差异'))
    expect(screen.getByText('+line')).toBeTruthy()
  })
})
