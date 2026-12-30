import { expect, test } from '@playwright/test'
import { launchLiveApp, sendTask, waitTurnDone } from './support/launch'

test('非默认空间的新项目可独立使用项目连接器，真实模型取回随机代号', async () => {
  const live = await launchLiveApp({ space: 73 })
  const { page, team } = live
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  try {
    if (process.env.MCP_TEST_KERNEL === 'installed')
      await page.evaluate(() => window.api.saveSettings({ codexKernel: 'installed' }))
    await page.getByRole('link', { name: '项目', exact: true }).click()
    await button('新建项目').click()
    await page.getByLabel('项目名称').fill('交付验收')
    await page.getByLabel('项目目标').fill('核实发布代号')
    team.connectors.graph = { kind: 'mcp', projectContext: true, name: '本体', ready: true, autoEnable: true, revision: 1 }
    await button('创建项目').click()
    await button('发起项目对话').click()
    await button('添加文件和工具').click()
    await button('连接器').click()
    await expect(page.getByRole('switch', { name: '本体' })).toBeChecked()
    await page.getByLabel('对话消息').click()
    await sendTask(page, '查一下当前项目最新发布代号是什么？')
    await waitTurnDone(page)
    expect(team.calls).toContain('query_objects')
    await expect(page.getByText(team.releaseCode, { exact: false }).last()).toBeVisible()
    await expect(page.locator('.turn-status').filter({ hasText: '已调用连接器' })).toHaveCount(0)
    await page.locator('.turn-duration').first().click()
    const group = page.getByRole('button', { name: /已调用连接器 \d+ 次/ }).first()
    await expect(group).toHaveAttribute('aria-expanded', 'false')
    await group.click()
    await expect(page.locator('.activity-l2').filter({ hasText: '本体 · query_objects' }).first()).toBeVisible()
  } finally {
    await live.close()
  }
})
