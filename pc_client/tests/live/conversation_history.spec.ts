import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { installedCodex } from '../../src/main/runtime/installed_codex'
import { createTimelineItem } from '../../src/shared/models/message'
import { launchLiveApp, sendTask, waitTurnDone } from './support/launch'

test('侧栏滚动条仅在滚动或指向右侧时显示，支持拖动且不挤压标题', async () => {
  const live = await launchLiveApp({
    history: (cwd, origin) => Array.from({ length: 18 }, (_, i) => ({
      id: String(i), ownerId: 'tester', workspaceId: 1, origin, threadId: null, engine: 'codex',
      title: ['项目进度与本周交付计划', '整理验收清单', '梳理客户端待办', '汇总会议纪要', '检查上线环境'][i] ?? `项目记录 ${i + 1}`,
      updatedAt: new Date(Date.now() - i * 3600000).toISOString(),
      environment: { cwd, model: '', providerId: '', knowledgeBaseLabel: '', expertSkillRoots: [] },
      messages: [createTimelineItem({ kind: 'userText', id: 'm', text: '汇总进度' })],
    })),
  })
  const { page } = live
  try {
    const list = page.locator('.recent-list')
    const box = (await list.boundingBox())!
    const thumb = () => list.evaluate(el => getComputedStyle(el).getPropertyValue('--recent-thumb'))
    const width = () => list.evaluate(el => el.clientWidth)
    const before = await width()
    const clear = 'rgba(0, 0, 0, 0)'
    await list.locator('.recent-row').first().hover()
    await list.screenshot({ path: test.info().outputPath('idle.png') })
    expect(await thumb()).toBe(clear)
    await page.mouse.wheel(0, 198)
    await expect.poll(thumb).not.toBe(clear)
    await list.screenshot({ path: test.info().outputPath('scrolling.png') })
    await expect.poll(thumb).toBe(clear)
    const edge = box.x + box.width - 6
    await page.mouse.move(edge, box.y + 8)
    await expect.poll(thumb).not.toBe(clear)
    expect(await width()).toBe(before)
    const start = await list.evaluate(el => el.scrollTop)
    expect(start).toBeGreaterThan(0)
    await page.mouse.move(edge, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(edge, box.y + box.height / 2 + 40, { steps: 5 })
    await page.mouse.up()
    await expect.poll(() => list.evaluate(el => el.scrollTop)).toBeGreaterThan(start)
    await page.mouse.move(box.x + 40, box.y + 30)
    await expect.poll(thumb).toBe(clear)
    await list.screenshot({ path: test.info().outputPath('stopped.png') })
  } finally {
    await live.close()
  }
})

test('侧栏悬停预览跟随最近和分组，避开窗口底部及右键菜单', async () => {
  const project = { projectId: 'client', projectTitle: '客户端系统', expertIds: [], skillIds: [], connectorIds: [] }
  const title = '检查 001 项目的桌面客户端和 enterprise_ontology 集成情况，汇总本次联调结果及需要跟进的任务'
  const live = await launchLiveApp({
    files: { 'codex_harness_client/report.md': '验收记录' },
    history: (cwd, origin) => Array.from({ length: 12 }, (_, i) => ({
      id: 'history-' + i, ownerId: 'tester', workspaceId: 1, origin, threadId: null, engine: 'codex',
      title: ['核对本周交付清单', title, '整理任务列表', '检查图片下载和网页跳转', '准备发布说明'][i] ?? '项目记录 ' + i,
      updatedAt: new Date(Date.now() - i * 3600000).toISOString(),
      environment: { cwd: join(cwd, 'codex_harness_client'), model: '', providerId: '', knowledgeBaseLabel: '', expertSkillRoots: [], project },
      messages: [
        createTimelineItem({ id: 'u', kind: 'userText', text: '检查本次改动' }),
        createTimelineItem({ id: 'a', kind: 'assistantText', text: '已在测试群发起正式会议，并使用当前客户端验证。私密测试会议和额外预览入口已移除。已完成桌面端回归验证。' }),
      ],
    })),
  })
  const { page, team } = live
  try {
    team.projects.push({ id: project.projectId, title: project.projectTitle, phase: 'ready', owner: 'tester', members: ['tester'] })
    await page.evaluate(() => window.api.workList())
    await page.setViewportSize({ width: 1280, height: 920 })
    const list = page.locator('.recent-list')
    const card = page.getByRole('tooltip')
    const rows = list.locator('.recent-row').filter({ hasText: title })
    await expect(rows).toHaveCount(2)
    for (const row of [rows.first(), rows.last()]) {
      await row.hover()
      await expect(card).toBeVisible()
      await expect(card.locator('strong')).toHaveText(title)
      await expect(card.locator('strong')).toHaveCSS('height', '40px')
      await expect(card.locator('strong')).toHaveCSS('-webkit-line-clamp', '2')
      await expect(card.locator('footer div')).toHaveText(['客户端系统', '本地', 'codex_harness_client'])
      const anchor = (await row.boundingBox())!
      const box = (await card.boundingBox())!
      expect(box.x).toBeGreaterThan(anchor.x + anchor.width)
      expect(Math.abs(box.y - anchor.y)).toBeLessThan(10)
      await page.keyboard.press('Escape')
      await expect(card).toBeHidden()
    }
    await page.mouse.move(680, 500)
    await rows.last().hover()
    await expect(card).toBeVisible()
    const { y } = (await card.boundingBox())!
    await page.screenshot({ path: test.info().outputPath('history.png'), clip: { x: 0, y: y - 122, width: 604, height: 358 } })
    await page.mouse.wheel(0, 500)
    await expect(card).toBeHidden()
    const end = list.locator('.recent-row').last()
    await end.hover()
    await expect(card.locator('strong')).toHaveText('项目记录 11')
    await expect(card.locator('strong')).toHaveCSS('height', '20px')
    const bottom = (await card.boundingBox())!
    expect(bottom.y + bottom.height).toBeLessThan(920)
    await end.click({ button: 'right' })
    await expect(page.locator('.chat-menu')).toBeVisible()
    await expect(card).toBeHidden()
  } finally {
    await live.close()
  }
})

test('用时折叠整轮执行过程，搜索可展开定位，最终答复始终可见', async () => {
  const live = await launchLiveApp({
    history: (cwd, origin) => [{
      id: 'report', ownerId: 'tester', workspaceId: 1, origin, threadId: null, engine: 'codex',
      title: '整理项目验收进度', updatedAt: new Date().toISOString(),
      environment: { cwd, model: '', providerId: '', knowledgeBaseLabel: '', expertSkillRoots: [] },
      messages: [
        createTimelineItem({ id: 'u', kind: 'userText', text: '整理本周的项目验收进度，列出还需要跟进的事项。' }),
        createTimelineItem({ id: 'p', kind: 'assistantText', phase: 'commentary', text: '我先核对验收清单和最新的联调记录。' }),
        createTimelineItem({ id: 's', kind: 'command', title: '搜索 · 验收规范' }),
        createTimelineItem({ id: 'c', kind: 'command', title: 'Get-Content checklist.md', text: '验收记录' }),
        createTimelineItem({ id: 'p2', kind: 'assistantText', phase: 'commentary', text: '清单里有两项待复测，我再确认一下负责人。' }),
        createTimelineItem({ id: 'a', kind: 'assistantText', phase: 'final_answer', elapsedSeconds: 132,
          text: '## 本周验收进度\n\n12 项验收中，**10 项已通过，2 项待复测**。\n\n- 开发组核对导出文件的格式。\n- 测试组复测断网重连。' }),
      ],
    }],
  })
  const { page } = live
  try {
    await page.setViewportSize({ width: 1280, height: 960 })
    const toggle = page.getByRole('button', { name: '用时 2分钟 12秒' })
    const progress = page.locator('.turn-steps')
    const answer = page.getByRole('heading', { name: '本周验收进度' })
    const list = page.locator('.turn-list-inner')
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(progress).toBeHidden()
    await expect(answer).toBeVisible()
    await list.screenshot({ path: test.info().outputPath('collapsed.png') })
    await toggle.click()
    await expect(page.getByRole('button', { name: '搜索了网络' })).toBeVisible()
    await expect(page.getByRole('button', { name: '已运行一条命令' })).toBeVisible()
    await expect(answer).toBeVisible()
    await list.screenshot({ path: test.info().outputPath('expanded.png') })
    await toggle.press('Enter')
    await expect(progress).toBeHidden()
    await page.keyboard.press('Control+f')
    await page.getByLabel('查找消息').fill('checklist.md')
    await expect(page.locator('.activity-l2.found-message')).toBeVisible()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  } finally {
    await live.close()
  }
})

test('对话图片可预览或下载，网页来源交给系统浏览器', async () => {
  const url = 'https://www.weather.com.cn/weather/101250101.shtml?day=7#forecast'
  const original = '<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="1200"></svg>'
  const live = await launchLiveApp({
    files: {
      'charts/气温 1.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><path d="M0 500L450 200L900 300" fill="none" stroke="blue" stroke-width="8"/></svg>',
      'charts/高清天气.svg': original,
    },
    history: (cwd, origin) => [{
      id: 'weather', ownerId: 'tester', workspaceId: 1, origin, threadId: null, engine: 'codex',
      title: '长沙天气', updatedAt: new Date().toISOString(),
      environment: { cwd, model: '', providerId: '', knowledgeBaseLabel: '', expertSkillRoots: [] },
      messages: [
        createTimelineItem({ id: 'u', kind: 'userText', text: '显示天气趋势图' }),
        createTimelineItem({ id: 'a', kind: 'assistantText', phase: 'final_answer',
          text: `![气温趋势](${encodeURI(cwd.replaceAll('\\', '/'))}/charts/气温%201.svg)\n\n![降雨量](missing.png)\n\n数据来自[中国天气网](${url})。\n\n[下载高清天气预报图](charts/高清天气.svg)` }),
      ],
    }],
  })
  const { app, page } = live
  try {
    const saved = test.info().outputPath('saved.svg')
    const opened = await app.evaluateHandle(({ shell, session }, destination) => {
      const urls: string[] = []
      shell.openExternal = async url => { urls.push(url) }
      session.defaultSession.once('will-download', (_, item) => item.setSavePath(destination))
      return urls
    }, saved)
    const image = page.getByAltText('气温趋势')
    await expect(image).toHaveJSProperty('naturalWidth', 900)
    await expect(image).toHaveCSS('height', '160px')
    await expect(page.getByText('降雨量（图片加载失败）')).toBeVisible()
    await page.getByRole('link', { name: '中国天气网' }).click()
    await expect.poll(() => opened.jsonValue()).toEqual([url])
    await expect(page.evaluate(() => window.api.openWebLink('file:///D:/weather.html'))).rejects.toThrow('网页地址无效')
    await page.getByRole('button', { name: '下载高清天气预报图' }).click()
    await expect(() => expect(readFileSync(saved, 'utf8')).toBe(original)).toPass({ timeout: 5000 })
    await expect(page.locator('.media-preview')).toHaveCount(0)
    await image.click()
    await expect(page.locator('.media-preview img')).toHaveJSProperty('naturalWidth', 900)
    await expect(image).toBeVisible()
  } finally {
    await live.close()
  }
})

test('本机 Codex 多轮对话保留命令、输出和书签', async () => {
  test.skip(!await installedCodex().catch(() => ''), '未安装 Codex')
  const live = await launchLiveApp({ files: { 'sample.txt': 'TURN_MARKER_82' } })
  const { page } = live
  try {
    await page.evaluate(() => window.api.saveSettings({ codexKernel: 'installed' }))
    await expect(page.getByRole('button', { name: '本机 Codex 模型' })).toBeVisible()
    await sendTask(page, '请执行一条 Get-Content sample.txt 命令，仅读取文件，不做修改。最后只回复文件内容。')
    const box = page.getByLabel('对话消息')
    const queued = '刚才的文件内容是什么？只回复内容，不要使用工具。'
    await box.fill(queued)
    await box.press('Tab')
    await expect(page.locator('.queued-row')).toContainText(queued)
    await waitTurnDone(page)
    await expect(page.locator('.queued-row')).toHaveCount(0)
    await expect(page.locator('.answer').first()).toContainText('TURN_MARKER_82')
    await expect(page.locator('.answer').last()).toContainText('TURN_MARKER_82')
    await expect(page.locator('.turn-time')).toHaveCount(2)
    const marks = page.locator('.turn-marks')
    const centerOffset = () => marks.evaluate(el => {
      const { top, bottom } = el.getBoundingClientRect()
      return Math.abs((top + bottom - window.innerHeight) / 2)
    })
    await expect.poll(centerOffset).toBeLessThanOrEqual(1)
    const first = page.getByRole('button', { name: '跳转到用户消息 1' })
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
    await page.getByTitle('收藏此轮对话').click()
    await expect(page.getByTitle('移除收藏')).toBeVisible()
    await first.click()
    const original = page.locator('.user-turn').first()
    await original.hover()
    await original.getByTitle('编辑消息').click()
    const editor = original.getByLabel('编辑消息')
    await editor.fill('取消编辑不会发消息')
    await editor.press('Escape')
    await expect(original).toContainText('sample.txt')
    const duration = page.locator('.turn-duration').first()
    await expect(duration).toHaveAttribute('aria-expanded', 'false')
    await duration.click()
    const group = page.getByRole('button', { name: /已运行(?:一条|\d+ 条)命令/ }).first()
    await group.click()
    const line = page.locator('.activity-l2').filter({ hasText: 'sample.txt' }).first()
    await expect(line).not.toContainText(/(?:powershell|pwsh)\.exe/i)
    const commandLabel = await line.innerText()
    await line.click()
    await expect(page.locator('.activity-l3')).toContainText('TURN_MARKER_82')
    await expect(page.getByTitle('复制命令')).toBeVisible()
    await expect(page.getByTitle('复制输出')).toBeVisible()
    await group.click()
    await expect(page.locator('.activity-l3')).toHaveCount(0)
    await duration.click()
    await page.keyboard.press('Control+f')
    await page.getByLabel('查找消息').fill('sample.txt')
    await expect(page.locator('.user-bubble.found-message')).toContainText('sample.txt')
    await page.getByLabel('查找消息').press('Enter')
    await expect(page.locator('.chat-search small')).toContainText('2 /')
    await page.getByLabel('查找消息').fill(commandLabel)
    await expect(page.locator('.activity-l2.found-message').first()).toContainText('sample.txt')
    await expect(duration).toHaveAttribute('aria-expanded', 'true')
    await page.keyboard.press('Escape')
    await expect(page.locator('.found-message')).toHaveCount(0)
  } finally {
    await live.close()
  }
})

test('侧栏同步旋转、后台完成和打开已读状态', async () => {
  const live = await launchLiveApp({})
  const { page } = live
  try {
    if (await installedCodex().catch(() => '')) {
      await page.evaluate(() => window.api.saveSettings({ codexKernel: 'installed' }))
      await expect(page.getByRole('button', { name: '本机 Codex 模型' })).toBeVisible()
    }
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await sendTask(page, '为项目验收写三条简短建议，不要调用工具。')
    const list = page.locator('.recent-list')
    const fans = list.locator('.recent-status svg')
    await expect(fans).toHaveCount(2, { timeout: 60000 })
    const rotation = () => fans.first().evaluate(el => getComputedStyle(el).transform)
    const start = await rotation()
    await expect.poll(rotation).not.toBe(start)
    await list.screenshot({ path: test.info().outputPath('running.png') })
    await page.getByRole('link', { name: '项目', exact: true }).click()
    const unread = list.getByRole('img', { name: '已完成，未读' })
    await expect(fans).toHaveCount(0, { timeout: 120000 })
    await expect(unread).toHaveCount(2)
    await list.screenshot({ path: test.info().outputPath('unread.png') })
    await unread.last().click()
    await expect(page.locator('.answer').last()).toBeVisible()
    await expect(list.locator('.recent-time')).toHaveCount(2)
    await expect.poll(() => page.evaluate(async () => (await window.api.getState()).conversations.some(c => c.unreadRunId))).toBe(false)
    await page.getByRole('link', { name: '项目', exact: true }).click()
    await expect(unread).toHaveCount(0)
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
