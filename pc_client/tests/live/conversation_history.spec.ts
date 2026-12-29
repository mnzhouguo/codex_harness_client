import { expect, test } from '@playwright/test'
import { launchLiveApp, waitTurnDone } from './support/launch'

test('新建和输入草稿不进入历史，发送首条消息后才显示', async () => {
  const live = await launchLiveApp({})
  const { page } = live
  try {
    const history = page.locator('.recent-list .recent-row')
    const start = page.getByRole('button', { name: '新建对话', exact: true })
    const box = page.getByLabel('对话消息')
    await expect(history).toHaveCount(0)
    await start.click()
    await box.fill('请回复收到')
    await expect(history).toHaveCount(0)
    await box.press('Enter')
    await expect(history.first()).toContainText('请回复收到', { timeout: 60000 })
    await waitTurnDone(page)
    await start.click()
    await expect(box).toHaveValue('')
    await expect(history.filter({ hasText: '新对话' })).toHaveCount(0)
    await expect(history.first()).toContainText('请回复收到')
  } finally {
    await live.close()
  }
})
