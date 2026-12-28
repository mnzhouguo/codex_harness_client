import { expect, test } from '@playwright/test'
import { launchLiveApp, sendTask, waitTurnDone } from './support/launch'

test('自然提问生成可检索的接口响应样例', async () => {
  const live = await launchLiveApp({})
  const { page } = live
  try {
    await sendTask(
      page,
      '前端要联调订单详情接口，请在这里给一个完整的成功响应样例，方便我们逐层核对取值。外层有 code、message 和 data，data 内有订单号、用户、两件商品和配送地址，地址包含省市和街道，每件商品有单价和数量。',
    )
    await waitTurnDone(page)
    await page.getByRole('button', { name: '在右侧查看 JSON 片段' }).first().click()
    const view = page.locator('.reading-body .json-view')
    await view.getByRole('searchbox').fill('code')
    await view.locator('.field-item[title="$.code"]').click()
    await expect(view.locator('.field-foot')).toContainText('$.code')
    await view.getByText('原文', { exact: true }).click()
    const payload = JSON.parse(await view.locator('pre').innerText())
    expect(payload.data).toBeTruthy()
    expect(Object.values(payload.data).some((v) => Array.isArray(v) && v.length === 2)).toBe(true)
  } finally {
    await live.close()
  }
})

test('自然提问可筛选回归失败项并保留追问草稿', async () => {
  const live = await launchLiveApp({})
  const { page } = live
  try {
    await sendTask(
      page,
      '刚跑完一轮回归。登录通过，注册通过，商品搜索通过，创建订单失败报 500，订单支付因环境问题跳过，消息通知失败报超时，退出登录通过。我要给研发同步每一项的结果，先处理哪些异常？',
    )
    await waitTurnDone(page)
    const results = page.locator('.answer .result-view').first()
    // Models may group the passing cases in one row. Verify all cases by name.
    for (const name of ['登录', '注册', '商品搜索', '创建订单', '订单支付', '消息通知', '退出登录']) {
      await expect(results.locator('tbody')).toContainText(name)
    }
    await results.getByText('失败 2 行').click()
    await expect(results.locator('tbody tr')).toHaveCount(2)
    await results.getByText('追问这 2 行').click()
    const draft = await page.getByLabel('对话消息').inputValue()
    expect(draft).toContain('500')
    expect(draft).toContain('超时')
    await expect(page.locator('.user-turn')).toHaveCount(1)
  } finally {
    await live.close()
  }
})

test('自然提问生成可展开的系统架构图', async () => {
  const live = await launchLiveApp({})
  const { page } = live
  try {
    await sendTask(
      page,
      '请直接在对话里画出系统架构图。网页和 App 经过 API 网关访问订单服务，订单服务写入 PostgreSQL，通过 Kafka 通知库存服务，还会读取 Redis 缓存。',
    )
    await waitTurnDone(page)
    const diagram = page.locator('.answer .diagram').first()
    await expect(diagram.getByRole('img')).toHaveJSProperty('complete', true)
    await expect(diagram.getByText('导出 PNG')).toBeEnabled()
    await diagram.getByText('源码').click()
    await expect(diagram.locator('pre')).toContainText(/Kafka/i)
    await diagram.getByText('图示').click()
    await diagram.getByText('展开').click()
    const dialog = page.getByRole('dialog', { name: '图表预览' })
    const size = await dialog.getByTitle('查看原始大小').innerText()
    await dialog.getByTitle('放大').click()
    await expect(dialog.getByTitle('查看原始大小')).not.toHaveText(size)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  } finally {
    await live.close()
  }
})

test('真实回复支持预算试算与清单追问', async () => {
  const live = await launchLiveApp({})
  const { page } = live
  try {
    await sendTask(
      page,
      '只输出两块 Markdown，不要读写文件。第一块为 calc 围栏，内容原样使用 {"人数":[30,1,50,"人"],"费用":["人数","*",60,"元"]}。第二块是两项未勾选的 GFM 清单，依次为“确认人数”和“预订场地”。',
    )
    await waitTurnDone(page)
    await page.getByRole('slider', { name: '人数' }).press('ArrowRight')
    await expect(page.locator('.calc-results')).toContainText('1,860元')
    await page.getByRole('checkbox', { name: '确认人数' }).check()
    await page.getByRole('button', { name: '继续处理' }).click()
    await expect(page.getByLabel('对话消息')).toHaveValue('请继续处理以下事项：\n- 预订场地')
    await expect(page.locator('.user-turn')).toHaveCount(1)
  } finally {
    await live.close()
  }
})

test('自然提问从需求文档摘录验收门槛并追问，再从消息返回原文', async () => {
  const live = await launchLiveApp({
    files: { '试点需求.md': '# 自助服务\n\n## 验收要求\n\n查询成功率不得低于 99.5%。' },
  })
  const { page } = live
  try {
    await sendTask(page, '请看工作目录里的试点需求.md，告诉我验收要求是什么，附上能点击查看的原文出处。')
    await waitTurnDone(page)
    await page.locator('.answer .file-link[title$="试点需求.md"]').first().click()
    const reader = page.locator('.reader')
    await reader.getByRole('button', { name: '预览', exact: true }).click()
    await reader.locator('.markdown-reader').getByText('查询成功率不得低于 99.5%。', { exact: true }).evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      window.getSelection()!.removeAllRanges()
      window.getSelection()!.addRange(range)
    })
    await reader.getByRole('button', { name: '引用选中内容' }).click()
    await expect(page.locator('.draft-quotes')).toContainText('验收要求')
    await expect(page.locator('.user-turn')).toHaveCount(1)
    await sendTask(page, '按照引用的标准，99.2% 达标吗？请简短说明。')
    await waitTurnDone(page)
    await expect(page.locator('.answer').last()).toContainText('99.5')
    await page.locator('.user-turn .message-quote button').click()
    await expect(reader.locator('.reading-tools')).toContainText('验收要求')
  } finally {
    await live.close()
  }
})
