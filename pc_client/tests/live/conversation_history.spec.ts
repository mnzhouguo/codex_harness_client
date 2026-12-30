import { expect, test } from '@playwright/test'
import { installedCodex } from '../../src/main/runtime/installed_codex'
import { launchLiveApp, sendTask, waitTurnDone } from './support/launch'

test('本机 Codex 多轮对话保留命令、输出和书签', async () => {
  test.skip(!await installedCodex().catch(() => ''), '未安装 Codex')
  const live = await launchLiveApp({ files: { 'sample.txt': 'TURN_MARKER_82' } })
  const { page } = live
  try {
    await page.evaluate(() => window.api.saveSettings({ codexKernel: 'installed' }))
    await expect(page.getByRole('button', { name: '本机 Codex 模型' })).toBeVisible()
    await sendTask(page, '请执行一条 Get-Content sample.txt 命令，仅读取文件，不做修改。最后只回复文件内容。')
    await waitTurnDone(page)
    await expect(page.locator('.answer').last()).toContainText('TURN_MARKER_82')
    await sendTask(page, '刚才的文件内容是什么？只回复内容，不要使用工具。')
    await waitTurnDone(page)
    await expect(page.locator('.answer').last()).toContainText('TURN_MARKER_82')
    await expect(page.locator('.turn-time')).toHaveCount(2)
    const marks = page.locator('.turn-marks')
    const centerOffset = () => marks.evaluate(el => {
      const { top, bottom } = el.getBoundingClientRect()
      return Math.abs((top + bottom - window.innerHeight) / 2)
    })
    await expect.poll(centerOffset).toBeLessThanOrEqual(1)
    const first = page.getByRole('button', { name: '定位第 1 轮对话' })
    await first.focus()
    await page.setViewportSize({ width: 1280, height: 900 })
    await expect.poll(centerOffset).toBeLessThanOrEqual(1)
    await expect.poll(() => first.evaluate(el => {
      const mark = el.getBoundingClientRect()
      const card = document.querySelector('.turn-preview')!.getBoundingClientRect()
      return Math.abs((mark.top + mark.bottom - card.top - card.bottom) / 2)
    })).toBeLessThanOrEqual(1)
    await first.hover()
    await expect(page.locator('.turn-excerpt')).toContainText('TURN_MARKER_82')
    await page.getByTitle('添加书签').click()
    await expect(page.getByTitle('移除书签')).toBeVisible()
    await first.click()
    const group = page.getByRole('button', { name: /已运行\d+ 条命令/ }).first()
    await group.click()
    const line = page.locator('.activity-l2').filter({ hasText: 'sample.txt' }).first()
    await expect(line).not.toContainText(/(?:powershell|pwsh)\.exe/i)
    await line.click()
    await expect(page.locator('.activity-l3')).toContainText('TURN_MARKER_82')
    await group.click()
    await expect(page.locator('.activity-l3')).toHaveCount(0)
  } finally {
    await live.close()
  }
})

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
