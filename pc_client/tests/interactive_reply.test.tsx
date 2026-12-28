/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it } from 'vitest'
import { calculateReply } from '../src/core/reply_calculator'
import { createTimelineItem } from '../src/shared/models/message'
import { ConversationTurnList } from '../src/renderer/src/components/conversation/ConversationTurnList'
import { MarkdownBody } from '../src/renderer/src/components/conversation/MarkdownBody'
import { useAppStore } from '../src/renderer/src/stores/app_store'

afterEach(() => {
  cleanup()
  useAppStore.setState({ activeId: null, drafts: {} })
})

const budget = '{"人数":[30,1,100,"人"],"餐费":["人数","*",60,"元"],"总计":["餐费","+",800,"元"]}'
const estimate = '```calc\n' + budget + '\n```'
const data = '|渠道|金额|转化率|\n|---|---|---|\n|线上|-10 万元|10%|\n|线下|15 万元|21%|'

it('preserves slider changes and checked items while replies grow and finish', async () => {
  useAppStore.setState({ activeId: 'chat' })
  useAppStore.getState().editDraft('chat', { text: '保留草稿' })
  const turn = (suffix: string, running: boolean) => (
    <ConversationTurnList
      running={running}
      conversationId="chat"
      messages={[
        createTimelineItem({
          id: 'reply',
          kind: 'assistantText',
          running,
          text: estimate + '\n\n- [x] 定场地\n- [ ] 审批' + suffix,
        }),
      ]}
    />
  )
  const { rerender } = render(turn('', true))
  await userEvent.click(screen.getByRole('checkbox', { name: '审批' }))
  fireEvent.change(screen.getByRole('slider', { name: '人数' }), { target: { value: '31' } })
  rerender(turn('\n- [ ] 发邀请', false))
  expect(screen.getByText('2,660元')).toBeTruthy()
  expect(screen.getByText('已完成 2 / 3')).toBeTruthy()
  await userEvent.click(screen.getByText('继续处理'))
  expect(useAppStore.getState().drafts.chat.text).toBe('保留草稿\n请继续处理以下事项：\n- 发邀请')
  await userEvent.click(screen.getByTitle('重置参数'))
  expect(screen.getByText('2,600元')).toBeTruthy()
})

it('keeps the original table, compares like units, and preserves the selected metric and row', async () => {
  const { rerender } = render(<MarkdownBody interactive text={data} />)
  expect(screen.getByRole('table')).toBeTruthy()
  await userEvent.click(screen.getByText('图表'))
  expect(screen.getByText('+25万元')).toBeTruthy()
  await userEvent.selectOptions(screen.getByLabelText('图表指标'), '2')
  expect(screen.getByText('+11 个百分点')).toBeTruthy()
  await userEvent.click(screen.getByText('线上'))
  rerender(<MarkdownBody interactive text={data + '\n|电话|10 万元|13%|'} />)
  expect(screen.getByText('线上 · 转化率')).toBeTruthy()
  await userEvent.click(screen.getByText('表格'))
  expect(within(screen.getByRole('table')).getByText('电话')).toBeTruthy()
  rerender(<MarkdownBody interactive text={'|项|值|\n|---|---|\n|A|12 元|\n|B|4 人|'} />)
  expect(screen.queryByText('图表')).toBeNull()
})

it('charts complete streamed rows, handles corrections and leaves document previews static', async () => {
  const source = '|月份|金额|\n|---|---|\n|一月|1,500|\n|二月|1,540|'
  const { rerender } = render(<MarkdownBody interactive text={source} />)
  expect(screen.getByText('+40')).toBeTruthy()
  rerender(<MarkdownBody interactive streaming text={source + '\n|三月|1,'} />)
  expect(screen.getByText('+40')).toBeTruthy()
  rerender(<MarkdownBody interactive streaming text={source + '\n|三月|1,780|'} />)
  await userEvent.click(screen.getByText('三月'))
  rerender(<MarkdownBody interactive text={source} />)
  expect(screen.getByText('+40')).toBeTruthy()
  rerender(<MarkdownBody cite={false} text={source + '\n\n' + estimate} />)
  expect(screen.queryByRole('slider')).toBeNull()
  expect(screen.queryByText('图表')).toBeNull()
})

it('shows diff views, preserving raw code and paths in adjacent fences', async () => {
  const { container } = render(
    <MarkdownBody
      interactive
      text={'```diff\n-昨天\n+今天\n 保留\n```\n\n```ts\nimport "./src/app.ts"\n```'}
    />,
  )
  const [diff, code] = container.querySelectorAll('pre')
  await userEvent.click(screen.getByText('原稿'))
  expect(diff.textContent).toBe('昨天\n保留')
  await userEvent.click(screen.getByText('修订稿'))
  expect(diff.textContent).toBe('今天\n保留')
  expect(code.textContent).toBe('import "./src/app.ts"')
})

it('rejects malformed data, unknown references, scripts and unbounded outputs', () => {
  for (const spec of [
    'null',
    '[]',
    'x()',
    '{"a":[1,4,2,""],"b":["a","*",1,""]}',
    '{"a":[1,0,2,""],"b":["a","*", "missing",""]}',
    '{"a":[1,0,2,""],"b":["a","eval",1,""]}',
  ]) {
    expect(calculateReply(spec, new Map())).toBeNull()
  }
  const { rerender } = render(<MarkdownBody interactive streaming text={'```calc\n{"a":'} />)
  expect(screen.getByText('正在准备试算…')).toBeTruthy()
  rerender(<MarkdownBody interactive text={'```calc\nalert(1)\n```'} />)
  expect(screen.getByText('alert(1)')).toBeTruthy()
  rerender(<MarkdownBody interactive text={'```calc\n{"a":[0,0,10,""],"b":[10,"/","a",""]}\n```'} />)
  expect(screen.getByText('无法计算')).toBeTruthy()
})
