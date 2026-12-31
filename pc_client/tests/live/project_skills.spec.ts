import { randomUUID } from 'node:crypto'
import { test, expect } from '@playwright/test'
import { launchLiveApp, sendTask, waitTurnDone } from './support/launch'

async function openSkills() {
  const live = await launchLiveApp({})
  const { page, team } = live
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const [report, review, other, expert] = Array.from({ length: 4 }, () => randomUUID())
  const stamp = 'W-' + randomUUID().slice(0, 8)
  const check = 'R-' + randomUUID().slice(0, 8)
  try {
    await page.getByRole('link', { name: '项目', exact: true }).click()
    await button('新建项目').click()
    await page.getByLabel('项目名称').fill('交付跟踪')
    await page.getByLabel('项目目标').fill('跟进本周交付')
    await button('创建项目').click()
    team.agents.push({ id: expert, role: '交付专家', skillIds: [report, review] })
    team.skills[report] = { name: '周报编制', description: '整理项目本周进展，生成周报', content: '整理进展与下周安排，周报必须附上本周归档编号 ' + stamp }
    team.skills[review] = { name: '上线评审', description: '审核发布条件', content: '检查回滚方案和监控覆盖，评审结论附上核验编号 ' + check }
    team.skills[other] = { name: '平面设计', description: '配色', content: '未绑定的技能' }
    Object.assign(team.projects[0], { experts: [{ id: expert }], skills: [report, review, other] })
    await button('发起项目对话').click()
    await page.getByTitle('选择本对话专家').click()
    await button('交付专家').click()
    await expect(page.getByTitle('选择本对话专家')).toContainText('交付专家')
    return { live, page, team, report, review, other, stamp, check }
  } catch (error) {
    await live.close()
    throw error
  }
}

test('技能菜单和斜杠共用标签，去重和移除均保留正文', async () => {
  const { live, page } = await openSkills()
  try {
    const box = page.getByLabel('对话消息')
    await box.fill('请检查')
    await page.getByRole('button', { name: '添加文件和工具' }).click()
    await page.getByRole('button', { name: '技能', exact: true }).click()
    const panel = page.getByRole('group', { name: '技能' })
    await expect(panel.getByText('平面设计')).toHaveCount(0)
    const search = panel.getByRole('textbox', { name: '搜索技能' })
    await search.fill('发布条件')
    await expect(panel.getByText('上线评审')).toBeVisible()
    await expect(panel.getByText('周报编制')).toHaveCount(0)
    await search.press('Enter')
    const chip = page.getByRole('button', { name: '移除技能「上线评审」' })
    await expect(chip).toBeVisible()
    await expect(box).toHaveValue('请检查')
    await expect(box).toBeFocused()
    await expect(panel).toBeHidden()
    await box.fill('请检查 /上线')
    await box.press('Enter')
    await expect(chip).toHaveCount(1)
    await expect(box).toHaveValue('请检查 ')
    await chip.click()
    await expect(chip).toHaveCount(0)
    await expect(box).toHaveValue('请检查 ')
    await expect(box).toBeFocused()
  } finally {
    await live.close()
  }
})

test('专家技能多选不显示未绑定项，发送前撤权保留草稿', async () => {
  const { live, page, team, report } = await openSkills()
  try {
    const box = page.getByLabel('对话消息')
    await box.fill('/')
    const options = page.locator('.skill-suggestions button')
    await expect(options).toHaveCount(2)
    await expect(page.getByText('平面设计')).toHaveCount(0)
    await options.first().click()
    await box.press('/')
    await options.last().click()
    const chips = page.locator('.draft-skill')
    await expect(chips).toHaveText(['周报编制', '上线评审'])
    await expect(box).toHaveValue('')
    await box.press('Backspace')
    await expect(chips).toHaveText(['周报编制'])
    await box.press('/')
    await options.last().click()
    await box.fill('整理交付情况')
    team.projects[0].skills = [report]
    await box.press('Enter')
    await expect(page.getByText(/所选技能不可用/)).toBeVisible()
    await expect(box).toHaveValue('整理交付情况')
    await expect(chips).toHaveText(['周报编制', '上线评审'])
    expect(team.skillRequests).toEqual([])
  } finally {
    await live.close()
  }
})

test('项目专家根据需求自动选技能并支持手动指定', async () => {
  const { live, page, team, report, review, other, stamp, check } = await openSkills()
  try {
    await sendTask(page, '这周登录联调已完成，支付联调推迟到下周。帮我写一份本周项目周报。')
    await waitTurnDone(page)
    await expect(page.getByText(stamp, { exact: false }).first()).toBeVisible({ timeout: 5000 })
    expect(team.skillRequests).toContain(report)
    expect(team.skillRequests).not.toContain(review)
    const box = page.getByLabel('对话消息')
    await box.fill('/')
    await expect(page.locator('.skill-suggestions button')).toHaveCount(2)
    await page.locator('.skill-suggestions button').filter({ hasText: '上线评审' }).click()
    await expect(box).toHaveValue('')
    await expect(page.locator('.draft-skill')).toHaveText('上线评审')
    await sendTask(page, '监控已开通，还没有回滚预案。可以发布吗？')
    await waitTurnDone(page)
    await expect(page.locator('.draft-skill')).toHaveCount(0)
    const sent = page.locator('.user-text').last()
    await expect(sent.locator('.skill-tag')).toHaveText('上线评审')
    await expect(sent).toContainText('监控已开通，还没有回滚预案。可以发布吗？')
    await expect(sent).not.toContainText('/技能「')
    await expect(sent.locator('button')).toHaveCount(0)
    await expect(page.getByText(check, { exact: false }).first()).toBeVisible({ timeout: 5000 })
    expect(team.skillRequests).toContain(review)
    expect(team.skillRequests).not.toContain(other)
  } finally {
    await live.close()
  }
})
