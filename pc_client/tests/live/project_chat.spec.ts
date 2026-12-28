import { expect, test } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchLiveApp, sendTask, waitTurnDone } from './support/launch'

test('首次发起项目对话可直接发送，产物保存在项目独立目录', async () => {
  const live = await launchLiveApp({})
  const { page } = live
  try {
    await page.getByRole('link', { name: '项目', exact: true }).click()
    await page.getByRole('button', { name: '新建项目' }).click()
    await page.getByLabel('项目名称').fill('目录验证')
    await page.getByLabel('项目目标').fill('生成测试文档')
    await page.getByRole('button', { name: '创建项目' }).click()
    await page.getByRole('button', { name: '发起项目对话' }).click()
    const group = page.locator('.group-trigger')
    await expect(group).toContainText('目录验证')
    const cwd = (await group.getAttribute('title'))!
    expect(cwd.startsWith(join(live.storeRoot, 'project-workspaces'))).toBe(true)
    await sendTask(page, '请直接在当前工作目录创建 project.txt，唯一一行写 PROJECT_OK。完成后简短回复。')
    const file = join(cwd, 'project.txt')
    await expect.poll(() => existsSync(file), { timeout: 90000 }).toBe(true)
    await waitTurnDone(page)
    expect(readFileSync(file, 'utf8').trim()).toBe('PROJECT_OK')
    expect(existsSync(join(live.cwd, 'project.txt'))).toBe(false)
  } finally {
    await live.close()
  }
})
