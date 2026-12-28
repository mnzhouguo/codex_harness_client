/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MarkdownBody } from '../src/renderer/src/components/conversation/MarkdownBody'
import { useAppStore } from '../src/renderer/src/stores/app_store'

afterEach(() => {
  cleanup()
  useAppStore.setState({ activeId: null, drafts: {} })
})

const reply = (text: string, streaming = false) => (
  <MarkdownBody text={text} interactive streaming={streaming} />
)
const trace =
  '|环节|开始|结束|耗时|\n|--|--|--|--|\n|鉴权|0 ms|25 ms|25 ms|\n|商品|25 ms|115 ms|90 ms|\n|库存|25 ms|165 ms|140 ms|\n|写单|165 ms|275 ms|110 ms|'
const trend = '|采样|P95|错误率|\n|--|--|--|\n|09:00|120 ms|0.2%|\n|09:05|460 ms|4.2%|\n|09:10|135 ms|0.4%|'
const tests = '|用例|结果|\n|---|---|\n|登录|✅ 通过|\n|创建订单|失败：500|\n|支付|跳过：环境|\n|推送|FAIL|'
const data = '{"data":{"items":[{"price":12},{"price":0,"unit.id":null}],"active":false}}'
const json = (value: string) => '```json\n' + value + '\n```'

it('uses elapsed time, not the sum of overlapping spans, and retains the source table', async () => {
  const { container, rerender } = render(reply(trace))
  expect(screen.getByText('0 – 275 ms')).toBeTruthy()
  const spans = container.querySelectorAll<HTMLElement>('.trace-track i')
  expect(spans[1].style.left).toBe(spans[2].style.left)
  expect(parseFloat(spans[2].style.width)).toBeCloseTo((140 / 275) * 100)
  await userEvent.click(screen.getByRole('button', { name: /商品/ }))
  expect(screen.getByText('25 – 115 ms')).toBeTruthy()
  await userEvent.click(screen.getByText('表格'))
  expect(within(screen.getByRole('table')).getByText('库存')).toBeTruthy()
  rerender(reply(trace.replace('140 ms', '130 ms')))
  expect(screen.queryByText('瀑布图')).toBeNull()
  rerender(reply(trace.replace('90 ms', '90 s')))
  expect(screen.queryByText('瀑布图')).toBeNull()
  rerender(reply(trace.replaceAll(' ms', '')))
  expect(screen.queryByText('瀑布图')).toBeNull()
  rerender(reply('**时间线（单位：毫秒）**\n\n' + trace.replaceAll(' ms', '')))
  expect(screen.getByText('瀑布图')).toBeTruthy()
  rerender(reply('单位：毫秒\n\n' + trace.replaceAll(' ms', '').replace('耗时', '耗时（秒）')))
  expect(screen.queryByText('瀑布图')).toBeNull()
})

it('compares samples by time, switches metrics and supports keyboard navigation', async () => {
  const { rerender } = render(reply(trend))
  expect(screen.getByText('峰值 · 09:05')).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: '09:00 120 ms' }))
  await userEvent.selectOptions(screen.getByLabelText('图表指标'), '2')
  expect(screen.getByText('09:00 · 错误率')).toBeTruthy()
  fireEvent.keyDown(screen.getByRole('button', { name: '09:00 0.2%' }), { key: 'ArrowRight' })
  expect(screen.getByText('09:05 · 错误率')).toBeTruthy()
  expect(screen.getByRole('button', { name: '09:05 4.2%' }).getAttribute('aria-pressed')).toBe('true')
  rerender(reply(trend.replace('09:10', '09:20')))
  expect(screen.queryByText('趋势')).toBeNull()
  rerender(reply(trend.replace('09:05', '09:00')))
  expect(screen.queryByText('趋势')).toBeNull()
  rerender(reply(trend.replaceAll(/\d+ ms/g, '0 ms')))
  expect(document.querySelector('.trend-plot polyline')?.getAttribute('points')).not.toMatch(/NaN|Infinity/)
})

it('filters failed tests, keeps skipped tests separate and adds only visible rows to the draft', async () => {
  useAppStore.setState({ activeId: 'dev' })
  useAppStore.getState().editDraft('dev', { text: '已有说明' })
  const { rerender } = render(reply(tests))
  expect(screen.getByText('跳过 1 行')).toBeTruthy()
  await userEvent.click(screen.getByText('失败 2 行'))
  expect(screen.queryByText('支付')).toBeNull()
  expect(screen.getByText('创建订单')).toBeTruthy()
  await userEvent.click(screen.getByText('追问这 2 行'))
  const text = useAppStore.getState().drafts.dev.text
  expect(text).toMatch(/已有说明[\s\S]+创建订单 · 失败：500[\s\S]+推送 · FAIL/)
  expect(text).not.toMatch(/登录|支付/)
  await userEvent.click(screen.getByText('表格'))
  expect(screen.getByText('支付')).toBeTruthy()
  rerender(reply(tests.replace('登录', '登录、注册、退出登录')))
  await userEvent.click(screen.getByText('结果', { selector: 'button' }))
  expect(screen.getByText('本表 4 行')).toBeTruthy()
  expect(screen.getByText('通过 1 行')).toBeTruthy()
  rerender(reply(tests.replace('FAIL', '审核中')))
  expect(screen.queryByText('结果', { selector: 'button' })).toBeNull()
})

it('inspects nested JSON and copies a complete path without rewriting the response', async () => {
  const user = userEvent.setup()
  const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
  const { container } = render(reply(json(data) + '\n\n字段 `data.items[0].price`'))
  expect(container.querySelector('.file-link')).toBeNull()
  await user.click(screen.getByLabelText('收起 $.data.items'))
  expect(screen.queryByText('price')).toBeNull()
  await user.type(screen.getByRole('searchbox'), 'price')
  expect(screen.getByText('2 项匹配')).toBeTruthy()
  await user.click(screen.getByText('$.data.items[1].price'))
  await user.click(screen.getByLabelText('复制字段路径'))
  expect(copy).toHaveBeenCalledWith('$.data.items[1].price')
  await user.clear(screen.getByRole('searchbox'))
  await user.click(screen.getByLabelText('展开 $.data.items'))
  expect(screen.getByTitle('$.data.items[1]["unit.id"]')).toBeTruthy()
  expect(screen.getByText('false')).toBeTruthy()
  await user.click(screen.getByText('原文'))
  expect(container.querySelector('pre')?.textContent).toBe(data)
  copy.mockRestore()
})

it('keeps partial, invalid, unsafe or oversized JSON as code and ignores noninteractive previews', () => {
  const { rerender } = render(reply('```json\n' + data, true))
  expect(screen.queryByText('字段树')).toBeNull()
  rerender(reply(json(data), true))
  expect(screen.getByText('字段树')).toBeTruthy()
  for (const value of [
    '{"a":}',
    '{"id":9007199254740993}',
    '{"x":1e999}',
    JSON.stringify(Array(1001).fill(1)),
    '[]',
  ]) {
    rerender(reply(json(value)))
    expect(screen.getByLabelText('复制代码')).toBeTruthy()
  }
  rerender(<MarkdownBody text={json(data) + '\n\n' + trace} />)
  expect(screen.queryByText('字段树')).toBeNull()
  expect(screen.queryByText('瀑布图')).toBeNull()
})
