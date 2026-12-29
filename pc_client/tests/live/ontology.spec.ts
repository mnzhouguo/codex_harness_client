import { expect, test } from '@playwright/test'
import { launchLiveApp, sendTask, waitTurnDone } from './support/launch'

test('非默认空间的新项目可按本机配置调用本体，真实模型取回随机代号', async () => {
  const live = await launchLiveApp({ space: 73 })
  const { page, team } = live
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  try {
    await page.getByRole('link', { name: '项目', exact: true }).click()
    await button('新建项目').click()
    await page.getByLabel('项目名称').fill('交付验收')
    await page.getByLabel('项目目标').fill('核实发布代号')
    await button('创建项目').click()
    await button('项目工作空间').click()
    await button('本体能力').click()
    await page.getByText('使用独立 MCP 服务', { exact: true }).click()
    await expect(page.getByText('已保存到本机')).toBeVisible()
    await button('完成').click()
    await button('发起项目对话').click()
    await expect(page.locator('.ontology-mode')).toContainText('项目本体')
    await sendTask(page, '请用项目本体的 query_objects 查询当前项目 releaseCode，只回复查到的发布代号。')
    await waitTurnDone(page)
    expect(team.calls).toContain('query_objects')
    await expect(page.getByText(team.releaseCode, { exact: false }).last()).toBeVisible()
  } finally {
    await live.close()
  }
})
