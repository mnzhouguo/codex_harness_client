/** @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from '@testing-library/react'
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
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('renders stored skill references in place without changing quotes, assistant text or message data', async () => {
    const text = '引用文件「指南.md」\n\n先 /技能「兼容性测试清单」 再 /本地技能「会议纪要」\nces'
    const prompt = { ...ask('skills'), text }
    const { container } = render(<ConversationTurnList running={false} messages={[
      prompt, { ...answer, text: '写法示例 /技能「说明」' }, ask('/技能「只选技能」'),
    ]} />)
    const bubble = container.querySelector('.user-text')!
    expect(screen.getByText('指南.md')).toBeTruthy()
    expect(bubble.textContent).toBe('先 兼容性测试清单 再 会议纪要\nces')
    expect(bubble.querySelectorAll('.skill-tag')).toHaveLength(2)
    expect(bubble.querySelector('button')).toBeNull()
    expect(container.querySelectorAll('.user-text .skill-tag')).toHaveLength(3)
    expect(screen.getByText('写法示例 /技能「说明」')).toBeTruthy()
    await userEvent.hover(screen.getByRole('button', { name: '跳转到用户消息 1' }))
    expect(container.querySelectorAll('.turn-excerpt .skill-tag')).toHaveLength(2)
    expect(prompt.text).toBe(text)
  })

  it('edits the text separately and sends only retained skills without changing the original', async () => {
    const send = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('api', { send })
    const user = userEvent.setup()
    const text = '/技能「测试」 /本地技能「测试」 ces'
    const { container } = render(<ConversationTurnList conversationId="c" running={false}
      messages={[{ ...ask('u'), text }, answer]} />)
    await user.click(screen.getByRole('button', { name: '编辑消息' }))
    expect((screen.getByLabelText('编辑消息') as HTMLTextAreaElement).value).toBe('ces')
    await user.click(screen.getByRole('button', { name: '移除技能「测试」' }))
    await user.keyboard(' 新内容{Enter}')
    expect(send).toHaveBeenCalledWith('c', '/本地技能「测试」 ces 新内容', [])
    expect(container.querySelectorAll('.user-text .skill-tag')).toHaveLength(2)
  })

  it('edits a prompt in place, cancels with Escape and sends a follow-up with the original attachments', async () => {
    const send = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('api', { send })
    const user = userEvent.setup()
    const prompt = { ...ask('原文'), paths: ['readme.md'] }
    render(<ConversationTurnList conversationId="c" running={false} messages={[prompt, answer]} />)
    const edit = () => user.click(screen.getByRole('button', { name: '编辑消息' }))
    await edit()
    await user.keyboard('附言{Escape}')
    expect(send).not.toHaveBeenCalled()
    await edit()
    await user.keyboard('{Shift>}{Enter}{/Shift}第二行')
    await user.click(screen.getByRole('button', { name: '复制编辑后的文本' }))
    expect(await navigator.clipboard.readText()).toBe('原文\n第二行')
    await user.click(screen.getByRole('button', { name: '作为新的追问发送' }))
    expect(send).toHaveBeenCalledWith('c', '原文\n第二行', ['readme.md'])
    expect(screen.getByText('原文')).toBeTruthy()
    expect(screen.getByText('已整理')).toBeTruthy()
  })

  it('copies the command separately from its output and shows a failed exit code and empty result', async () => {
    const user = userEvent.setup()
    const failed = { ...cmd('ls'), commandStatus: 'failed' as const, exitCode: 1 }
    render(<ConversationTurnList running={false} messages={[failed, { ...cmd('pwd'), text: '' }]} />)
    await user.click(screen.getByText('已运行2 条命令'))
    await user.click(screen.getByText('命令执行失败（ls）'))
    expect(screen.getByText('退出代码 1')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '复制命令' }))
    expect(await navigator.clipboard.readText()).toBe('ls')
    await user.click(screen.getByRole('button', { name: '复制输出' }))
    expect(await navigator.clipboard.readText()).toBe('输出 ls')
    await user.click(screen.getByText('已运行 pwd'))
    expect(screen.getByText('无输出')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: '复制输出' })).toHaveLength(1)
  })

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
    expect(screen.getByText('确认写入项目')).toBeTruthy()
    expect(container.textContent).not.toContain(id)
    const previous = screen.getByRole('button', { name: /项目变更预览.*已提交/ })
    expect(previous.getAttribute('aria-expanded')).toBe('false')
    await userEvent.click(previous)
    expect(previous.getAttribute('aria-expanded')).toBe('true')
    await userEvent.click(previous)
    expect(container.querySelector('.turn-status, .activity-l3')).toBeNull()
    const summary = screen.getByText('已写入项目 · 1 项计划')
    await userEvent.click(summary)
    expect(screen.getByRole('button', { name: '复制回执' })).toBeTruthy()
    expect(container.querySelector('.activity-l3')?.textContent).toContain('"receipt": "' + id + '"')
    await userEvent.click(summary)
    expect(container.querySelector('.activity-l3')).toBeNull()
  })

  it('keeps receipt IDs out of previews without rewriting ordinary prompts or the source', async () => {
    const id = '7ea2f29f-3f7a-4b40-9417-bb0690fe612a'
    const original = ask('确认执行 ' + id)
    const verify = ask('验证回滚 ' + id)
    const { container } = render(<ConversationTurnList running={false} messages={[
      original, answer, verify, status('事务验证回执 {"rolledBack":true,"verified":true}'),
    ]} />)
    expect(screen.getByText(original.text)).toBeTruthy()
    expect(screen.getByText('验证并回滚')).toBeTruthy()
    await userEvent.hover(screen.getByRole('button', { name: '跳转到用户消息 2' }))
    const preview = container.querySelector('.turn-excerpt')!.textContent
    expect(preview).toContain('事务验证通过 · 已回滚 · 未写入业务数据')
    expect(preview).not.toContain(id)
    expect(verify.text).toBe('验证回滚 ' + id)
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

  it('folds progress on completion and preserves the expanded commands when reopened', async () => {
    const messages = [ask('列目录'), note('开始检查'), cmd('dir'), cmd('ls'), note('核对结果'), cmd('pwd')]
    const view = render(<ConversationTurnList running messages={messages} />)
    expect(screen.getByText('开始检查')).toBeTruthy()
    expect(screen.getByText('核对结果')).toBeTruthy()
    expect(screen.queryByText('已运行 dir')).toBeNull()
    await userEvent.click(screen.getByText('已运行2 条命令'))
    view.rerender(<ConversationTurnList running messages={[...messages, { ...answer, running: true }]} />)
    expect(screen.queryByRole('button', { name: /用时|执行过程/ })).toBeNull()
    expect(screen.getByRole('button', { name: '已运行 dir' })).toBeTruthy()
    view.rerender(<ConversationTurnList running={false} messages={[...messages, { ...answer, elapsedSeconds: 132 }]} />)
    const duration = screen.getByRole('button', { name: '用时 2分钟 12秒' })
    expect(duration.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('button', { name: '已运行 dir' })).toBeNull()
    expect(screen.getByText('开始检查').closest('[hidden]')).toBeTruthy()
    expect(screen.getByText('已整理').closest('[hidden]')).toBeNull()
    expect(screen.queryByText('已完成 132s')).toBeNull()
    await userEvent.click(duration)
    expect(duration.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('已整理')).toBeTruthy()
    expect(screen.getByText('开始检查')).toBeTruthy()
    expect(screen.getByText('已运行 dir')).toBeTruthy()
    expect(screen.queryByText('已运行 pwd')).toBeNull()
    await userEvent.click(screen.getByText('已运行 ls'))
    expect(screen.getByText(/输出 ls/)).toBeTruthy()
    await userEvent.click(duration)
    expect(screen.queryByRole('button', { name: '复制输出' })).toBeNull()
    await userEvent.click(duration)
    await userEvent.click(screen.getByText('已运行 dir'))
    expect(screen.getAllByRole('button', { name: '复制输出' })).toHaveLength(2)
    await userEvent.click(screen.getByText('已运行 dir'))
    expect(screen.queryByText(/输出 dir/)).toBeNull()
    expect(screen.getByText(/输出 ls/)).toBeTruthy()
    await userEvent.click(screen.getByText('已运行2 条命令'))
    expect(screen.queryByText(/输出 ls/)).toBeNull()
    expect(screen.getByText('已运行一条命令')).toBeTruthy()
  })

  it('keeps past turns independent from a running, interrupted or failed follow-up', async () => {
    const done = [ask('首轮'), note('正在核对'), cmd('搜索 · 天气'), status('已调用连接器 · 项目 · 查询'),
      status('已加载技能 · 汇总'), { ...answer, elapsedSeconds: 10 }]
    const next = [ask('继续'), note('继续检查'), cmd('dir')]
    const view = render(<ConversationTurnList running messages={[...done, ...next]} />)
    const first = screen.getByRole('button', { name: '用时 10秒' })
    expect(screen.getByText('继续检查').closest('[hidden]')).toBeNull()
    expect(screen.getByText('搜索了网络').closest('[hidden]')).toBeTruthy()
    await userEvent.click(first)
    expect(screen.getByRole('button', { name: '已调用连接器 1 次' })).toBeTruthy()
    expect(screen.getByText('已加载技能 · 汇总').closest('[hidden]')).toBeNull()
    for (const message of ['已停止', '连接失败']) {
      view.rerender(<ConversationTurnList running={false} messages={[...done, ...next, status(message)]} />)
      expect(screen.getByRole('status').textContent).toContain(message)
      expect(screen.getByText('继续检查').closest('[hidden]')).toBeNull()
      expect(screen.queryByText('执行过程')).toBeNull()
    }
    view.rerender(<ConversationTurnList running={false} messages={[...done, ...next, { ...answer, id: 'a2' }]} />)
    expect(screen.getByRole('button', { name: '执行过程' }).getAttribute('aria-expanded')).toBe('false')
    expect(first.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('继续检查').closest('[hidden]')).toBeTruthy()
  })

  it('does not show an empty disclosure for direct replies', () => {
    render(<ConversationTurnList running={false} messages={[ask('你好'), { ...answer, elapsedSeconds: 3 }]} />)
    expect(screen.queryByRole('button', { name: /用时|执行过程/ })).toBeNull()
    expect(screen.getByTitle('用时 3秒').tagName).toBe('TIME')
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
    const mark = screen.getByRole('button', { name: '跳转到用户消息 1' })
    await userEvent.hover(mark)
    expect(container.querySelector('.turn-excerpt')?.textContent).toBe('启动服务已整理')
    const turn = container.querySelector<HTMLElement>('.user-turn')!
    turn.scrollIntoView = vi.fn()
    await userEvent.click(mark)
    expect(turn.scrollIntoView).toHaveBeenCalledWith({ block: 'start' })
    expect(container.querySelector('.turn-preview')).toBeNull()
    await userEvent.keyboard('{ArrowDown}')
    expect(screen.getByTitle('移除收藏').getAttribute('aria-pressed')).toBe('true')
    expect(container.querySelector('.turn-excerpt')?.textContent).toBe('继续下一轮')
    await userEvent.keyboard('{ArrowRight}')
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTitle('移除收藏')))
    await userEvent.keyboard('{Escape}')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /跳转到用户消息 2/ }))
    expect(container.querySelector('.turn-preview')).toBeNull()
  })

  it('keeps file diffs accessible alongside commands', async () => {
    const file = createTimelineItem({ id: 'f', kind: 'fileChange', paths: ['dir/readme.md'], text: '+line' })
    render(<ConversationTurnList running={false} messages={[ask('修改文件'), cmd('pwd'), file, answer]} />)
    await userEvent.click(screen.getByRole('button', { name: '执行过程' }))
    await userEvent.click(screen.getByText('已编辑一个文件'))
    expect(screen.getByText('编辑 readme.md')).toBeTruthy()
    await userEvent.click(screen.getByText('查看差异'))
    expect(screen.getByText('+line')).toBeTruthy()
    await userEvent.click(screen.getByText('收起差异'))
    expect(screen.queryByText('+line')).toBeNull()
  })
})
