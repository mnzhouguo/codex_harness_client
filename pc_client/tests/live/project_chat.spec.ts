import { expect, test } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchLiveApp, sendTask, waitTurnDone } from './support/launch'

test('旧项目对话可以选择新增授权的专家，撤权后发送前拦截', async () => {
  const live = await launchLiveApp({})
  const { page, team } = live
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  try {
    await page.getByRole('link', { name: '项目', exact: true }).click()
    await button('新建项目').click()
    await page.getByLabel('项目名称').fill('授权验证')
    await page.getByLabel('项目目标').fill('核对授权变化')
    await button('创建项目').click()
    await button('发起项目对话').click()
    const picker = page.getByTitle('选择本对话专家')
    await expect(picker).toContainText('选择专家')
    const id = randomUUID()
    team.agents.push({ id, role: '交付专家', responsibility: '检查验收标准与上线材料' },
      { id: randomUUID(), role: '其他项目专家', responsibility: '检查验收标准' })
    team.projects[0].experts = [{ id }]
    await picker.click()
    const search = page.getByRole('textbox', { name: '搜索专家' })
    await expect(search).toBeFocused()
    await search.fill('验收标准')
    await expect(button('交付专家')).toBeVisible()
    await expect(button('其他项目专家')).toHaveCount(0)
    await search.press('Enter')
    await expect(picker).toContainText('交付专家')
    await button('添加文件和工具').click()
    await button('专家').click()
    const panel = page.getByRole('group', { name: '专家', exact: true })
    await expect(panel.getByRole('button', { name: '交付专家' })).toHaveAttribute('aria-pressed', 'true')
    await button('不指定专家').click()
    await expect(picker).toContainText('选择专家')
    await picker.click()
    await button('交付专家').click()
    await expect(picker).toContainText('交付专家')
    team.projects[0].experts = []
    await page.getByLabel('对话消息').fill('验证撤权')
    await page.getByLabel('对话消息').press('Enter')
    await expect(page.getByText(/专家未授权/)).toBeVisible()
    await expect(page.getByLabel('对话消息')).toHaveValue('验证撤权')
  } finally {
    await live.close()
  }
})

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

test('手工建立目标计划和任务，真实模型从任务对话获取关联目标计划与验收标准', async () => {
  const live = await launchLiveApp({ space: 76 })
  const { page, team } = live
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const plan = 'PLAN-' + randomUUID().slice(0, 8)
  const criteria = 'CHECK-' + randomUUID().slice(0, 8)
  try {
    await page.getByRole('link', { name: '项目', exact: true }).click()
    await button('新建项目').click()
    await page.getByLabel('项目名称').fill('交付平台')
    await page.getByLabel('项目目标').fill('验收新接口')
    await button('创建项目').click()
    await button('目标计划').click()
    await button('新建目标计划').click()
    await page.getByLabel('目标计划名称').fill(plan)
    await button('创建目标计划').click()
    await button('查看「' + plan + '」的任务').click()
    await button('新建任务').click()
    await page.getByLabel('任务名称').fill('复核交付')
    await page.getByLabel('负责人').selectOption({ label: '林晨' })
    await page.getByLabel('验收标准').fill(criteria)
    await button('创建任务').click()
    await button('复核交付').click()
    await button('发起任务对话').click()
    expect(team.calls).toEqual(['list_actions', 'preview_action', 'execute_action', 'list_actions', 'preview_action', 'execute_action'])
    await sendTask(page, '请根据当前任务上下文，逐字告诉我关联目标计划的名称和验收标准。')
    await waitTurnDone(page)
    for (const code of [plan, criteria]) await expect(page.getByText(code, { exact: false }).last()).toBeVisible()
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
