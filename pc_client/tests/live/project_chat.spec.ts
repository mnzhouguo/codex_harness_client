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
    await expect(page.locator('.ontology-mode')).toHaveCount(0)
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

test('配置本机目录和项目记忆后，真实模型在指定成果目录写入文档', async () => {
  const live = await launchLiveApp({})
  const { page } = live
  try {
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await page.getByRole('link', { name: '项目', exact: true }).click()
    await button('新建项目').click()
    await page.getByLabel('项目名称').fill('本地空间验证')
    await page.getByLabel('项目目标').fill('验证交付目录和记忆')
    await button('创建项目').click()
    await button('项目工作空间').click()
    const root = join(live.cwd, 'project')
    await page.getByLabel('项目根目录', { exact: true }).fill(root)
    await button('保存目录').click()
    await expect(page.getByText('已保存到本机')).toBeVisible()
    await button('项目记忆').click()
    await button('新建项目记忆').click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('名称', { exact: true }).fill('交付代号')
    await dialog.getByLabel('内容', { exact: true }).fill('本项目交付代号为 ORBIT_7295。')
    await button('保存').click()
    await button('完成').click()
    await button('发起项目对话').click()
    await expect(page.locator('.group-trigger')).toHaveAttribute('title', join(root, 'workspace'))
    await sendTask(page, '将项目记忆中的交付代号写入本项目交付成果目录下的 brief.md，请直接创建文件，完成后简短回复。')
    const result = join(root, 'outputs', 'brief.md')
    await waitTurnDone(page)
    expect(existsSync(result)).toBe(true)
    expect(readFileSync(result, 'utf8')).toContain('ORBIT_7295')
  } finally {
    await live.close()
  }
})
