import { chromium } from 'playwright'
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { tmpdir } from 'node:os'
import { addAccount } from '../../../oh_server_ma/domains/task/server/team.ts'
import { getPool } from '../../../oh_server_ma/server/src/db/pool.ts'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
const transfer = process.env.WORK_LIVE === 'transfer'
const live = transfer || process.env.WORK_LIVE === 'yes'
let sample
const pool = getPool()
const password = randomUUID(),
  name = '研发' + randomUUID().slice(0, 5)

import { createRequire } from 'node:module'
const req = createRequire(import.meta.url)
const { LocalStore } = req('../src/core/local_store.ts')
const { llmProviders, codexModel, activeProviderId } = live
  ? JSON.parse(LocalStore.open('mvp_chat_state_v2.json').read() || '{}')
  : {}
const data = new Map([
  ['mvp_chat_state_v2.json', JSON.stringify({ llmProviders, codexModel, activeProviderId })],
])
LocalStore.open = (key) => ({ read: () => data.get(key) ?? null, write: (value) => data.set(key, value) })
process.env.PC_CLIENT_PORT = '5185'
process.chdir(join(import.meta.dirname, '..'))
const config = req('../vite.config.ts').default
const { createServer } = req('vite')
const server = await createServer({ ...config, configFile: false, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch({ channel: 'chrome', headless: true })
let id, testerId
const page = await browser.newPage({ viewport: { width: 1360, height: 860 } })
page.setDefaultTimeout(6000)
page.on('pageerror', (e) => console.log('pageerror', e.message))
const shot = (label) => page.screenshot({ path: join(tmpdir(), 'rd-' + label + '.png') })
const button = (name) => page.getByRole('button', { name, exact: true }).first()
const input = (k) => page.locator('[name="' + k + '"]')
const desktop = { width: 1360, height: 860 }
const audit = async (label) => {
  if (!(await page.evaluate(() => !!window.axe))) {
    const path = join(import.meta.dirname, '../../../oh_server_ma/node_modules/axe-core/axe.min.js')
    await page.route('**/__audit.js', (route) =>
      route.fulfill({ path, contentType: 'application/javascript' }),
    )
    await page.addScriptTag({ url: '/__audit.js' })
  }
  const issues = await page.evaluate(async () => {
    const { violations } = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    })
    return violations.map((v) => [v.id, v.nodes.map((node) => node.target.join(' ')).slice(0, 5)])
  })
  console.log(label, JSON.stringify(issues))
  return issues
}
async function checkWidth(selector, label) {
  for (const [width, height] of [[1280, 800], [1440, 900], [1920, 1080]]) {
    await page.setViewportSize({ width, height })
    await page.locator(selector).first().waitFor()
    await page.waitForTimeout(120)
    const overflow = await page
      .locator(selector)
      .evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth + 2).map((el) => el.className))
    assert.deepEqual(overflow, [], label + ' ' + width + 'px overflow ' + overflow.join(','))
  }
  await page.setViewportSize(desktop)
}
const testerName = '测试' + randomUUID().slice(0, 5)
const checks = []
try {
  if (transfer) {
    sample = mkdtempSync(join(tmpdir(), 'work-transfer-'))
    cpSync('../samples/harmony-layout', sample, {
      recursive: true,
      filter: (source) =>
        !/(?:\.p12|\.p7b|\.cer|local\.properties|oh_modules|\.idea|[\\/]build)$/.test(source),
    })
    // Exercise transfer and consent without representing a fixture as a device build.
    process.env.WORK_HVIGOR_JS = join(sample, 'transfer-fixture.cjs')
    writeFileSync(
      process.env.WORK_HVIGOR_JS,
      `const fs=require('node:fs')
const dir='entry/build/default/outputs/default'
fs.mkdirSync(dir,{recursive:true})
fs.writeFileSync(dir+'/transfer-fixture-signed.hap','NOT AN APPLICATION - TRANSFER TEST')`,
    )
  }
  id = await addAccount(1, { name, password }, true, true)
  await page.goto('http://127.0.0.1:3780/work')
  await page.getByPlaceholder('管理员账号').fill(name)
  await page.getByPlaceholder('密码（至少 10 位）').fill(password)
  await button('登录管理').click()
  await page.getByPlaceholder('新员工账号').waitFor()
  if (!transfer) {
    await page.getByPlaceholder('新员工账号').fill(testerName)
    await page.getByPlaceholder('密码（至少 10 位）').fill(password)
    const created = page.waitForResponse(
      (r) => r.url().endsWith('/api/work/team') && r.request().postDataJSON()?.op === 'provision',
    )
    await button('添加员工').click()
    testerId = (await (await created).json()).id
    assert(testerId)
    await page.getByText('已添加员工 ' + testerName).waitFor()
    await page.getByPlaceholder('新员工账号').waitFor()
  }
  await button('退出管理').click()
  await page.goto('http://localhost:5185/#/projects')
  if (await button('退出账号').isVisible()) await button('退出账号').click()
  await button('登录').click()
  await input('name').waitFor()
  checks.push(...(await audit('login')))
  await input('name').fill(name)
  await input('password').fill('invalid-password')
  await button('登录').click()
  await page.locator('[role=dialog] [role=alert]').waitFor()
  assert.equal(await input('name').inputValue(), name)
  await input('password').fill(password)
  await button('登录').click()
  await button('新建项目').click()
  await page.keyboard.press('Escape')
  await page.locator('.new-project').waitFor({ state: 'hidden' })
  await button('新建项目').click()
  if (testerId) await input('tester').selectOption(testerId)
  await input('title').fill(transfer ? '传输测试 · 无真实安装包' : '鸿蒙平板 · 横竖屏适配')
  await input('goal').fill('修复横屏状态下提交按钮被遮挡的问题，保留竖屏交互。')
  await input('criteria').fill('横屏时底部提交按钮完整可见，点击后提示提交成功\n竖屏切换后仍可正常提交')
  await input('approved').check()
  checks.push(...(await audit('create')))
  await checkWidth('.new-project,.new-project form', 'create')
  await shot('create')
  await button('创建并规划').click()
  await page.locator('.project-tabs').waitFor()
  await shot('project-overview')
  checks.push(...(await audit('project-overview')))
  await checkWidth('.project-detail,.plan-summary', 'project-overview')
  await button('停用项目能力').click()
  await button('确认停用').click()
  await button('重新启用 v1').click()
  await page.locator('.project-tabs button').filter({ hasText: '任务' }).click()
  await button('确认并授权执行').click()
  await button('选择工程并执行').waitFor()
  await button('发起任务对话').first().click()
  await page.locator('textarea').first().fill('/')
  if ((await page.locator('.suggest-list button').count()) > 1) throw Error('wrong skills')
  await page.locator('.suggest-list button').first().click()
  await page.locator('textarea').first().dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  if (!(await page.locator('textarea').first().inputValue())) throw Error('IME')
  await page.getByText('选择专家', { exact: true }).first().click()
  await page.locator('.expert-menu button').nth(1).click()
  await page.waitForTimeout(300)
  await button('运行环境').click()
  await page.locator('.runtime-info').waitFor()
  await shot('chat')
  await page.locator('.delivery-pages').getByText('文件', { exact: true }).click()
  await page.locator('.workspace-tree').waitFor()
  await page.locator('.delivery-pages').getByText('运行环境', { exact: true }).click()
  checks.push(...(await audit('chat')))
  await page.keyboard.press('Escape')
  await page.locator('.runtime-info').waitFor({ state: 'hidden' })
  await checkWidth('.chat-pane,.composer,.composer-bar', 'chat')
  await page.locator('.send').click()
  await page.getByText('请先选择工作目录', { exact: true }).waitFor()
  checks.push(...(await audit('no workspace')))
  assert.match(await page.getByLabel('对话消息').inputValue(), /横竖屏适配/)
  await button('管理对话').click()
  const title = page.getByLabel('对话名称')
  await title.fill('横竖屏适配与多设备窗口缩放后的提交区域验证'.repeat(4))
  await button('重命名').click()
  await page
    .locator('.chat-title strong')
    .getByText(/多设备窗口/)
    .waitFor()
  await checkWidth('.chat-pane,.composer,.composer-bar', 'long-name')
  await button('管理对话').click()
  await title.fill('横竖屏交互验证')
  await button('重命名').click()
  await button('管理对话').click()
  await page.keyboard.press('Escape')
  await page.locator('.chat-pop').waitFor({ state: 'hidden' })
  await page.getByLabel('对话消息').fill('准备验证')
  await button('运行环境').click()
  await page.locator('.runtime-info').waitFor()
  if (live && !transfer) {
    await page.getByText('选择分组', { exact: true }).first().click()
    page.once('dialog', (dialog) => dialog.accept(join(process.cwd(), '../samples/harmony-layout')))
    await page.getByText('选择本地文件夹', { exact: true }).click()
    await page.waitForTimeout(500)
    await page
      .locator('textarea')
      .first()
      .fill(
        '请直接依据我提供的验收标准，不执行工具、不访问文件、不改代码，用两条简短清单列出要做的真机验证。每项以 Markdown 的 - [ ] 开头。末行只写“清单已整理”。',
      )
    await page.locator('.send').click()
    await page.getByText('清单已整理', { exact: false }).last().waitFor({ timeout: 90000 })
    await page.waitForFunction(() => document.body.innerText.split('清单已整理').length > 2, undefined, {
      timeout: 90000,
    })
    await page.waitForTimeout(1500)
    await shot('reply')
    await page.locator('[title="有帮助"]').first().click()
    await page.locator('[title="有帮助"][aria-pressed="true"]').first().waitFor()
    checks.push(...(await audit('reply')))
    await page.locator('.model-btn').first().click()
    await page.locator('.model-menu').waitFor()
    assert(
      await page.locator('.model-menu').evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight),
    )
    await page.keyboard.press('Escape')
    await page.locator('.model-menu').waitFor({ state: 'hidden' })
    await checkWidth('.chat-pane,.runtime-info', 'environment')
    await page.keyboard.press('Escape')
    await page.locator('.runtime-info').waitFor({ state: 'hidden' })
    await checkWidth('.chat-pane,.composer,.composer-bar,.turn-list', 'reply')
    console.log('REAL UI response ok')
  }
  await page.getByRole('link', { name: '我的任务', exact: true }).click()
  await page.locator('.personal-list button').first().waitFor()
  await page.locator('.task-table[aria-busy=false]').waitFor()
  await shot('tasks')
  checks.push(...(await audit('tasks')))
  await checkWidth('.tasks-home,.task-table,.personal-list', 'tasks')
  await page
    .getByRole('button', { name: /^等待前置/ })
    .first()
    .click()
  assert.equal(await page.locator('.personal-list button').count(), transfer ? 2 : 1)
  await page.getByLabel('搜索任务').fill('无结果-XYZ')
  await button('清除筛选').click()
  await page.locator('.personal-list button').last().click()
  await page.locator('.project-execution article[aria-current=true]').waitFor()
  assert.match(page.url(), /task=.*-2$/)
  await page.getByRole('link', { name: '我的任务', exact: true }).click()
  await page.locator('.personal-list button').first().waitFor()
  if (transfer) {
    await page.locator('.personal-list button').first().click()
    page.once('dialog', async (d) => {
      page.once('dialog', (q) => q.accept())
      await d.accept(sample)
    })
    await button('选择工程并执行').click()
    await page.getByText('待确认共享', { exact: true }).first().waitFor({ timeout: 180000 })
    const entry = 'entry/src/main/ets/pages/Index.ets'
    assert.notEqual(
      readFileSync(join(sample, entry), 'utf8'),
      readFileSync(join('../samples/harmony-layout', entry), 'utf8'),
    )
    const choose = async () => {
      page.once('dialog', (d) =>
        d.accept(join(sample, 'entry/build/default/outputs/default/transfer-fixture-signed.hap')),
      )
      await page.getByRole('button', { name: /选择.*HAP/ }).click()
      await button('确认共享').waitFor()
    }
    await choose()
    await button('保留本地').click()
    await page.getByText('文件已保留在本机，未上传。').waitFor()
    assert.equal(await button('下载').count(), 0)
    await choose()
    await button('确认共享').click()
    await button('下载').waitFor()
    await button('提交真机记录').waitFor()
    console.log(
      'PASS Codex edit, fixture-only transfer, explicit cancel and resubmit, waiting for human test',
    )
  }
  if (testerId) {
    await page.keyboard.press('Alt+n')
    await page.locator('.composer textarea').waitFor()
    await page.getByRole('link', { name: '项目', exact: true }).click()
    await button('退出账号').click()
    await button('登录').click()
    await input('name').fill(testerName)
    await input('password').fill(password)
    await button('登录').click()
    await button('退出账号').waitFor()
    await page.locator('.access-hint').waitFor()
    assert.equal(await page.locator('.project-entry').count(), 1)
    await page.locator('.project-entry').first().waitFor()
    assert(await button('新建项目').isDisabled())
    checks.push(...(await audit('tester')))
    await shot('projects')
    await checkWidth('.projects-home,.project-entry', 'projects')
    await page.getByLabel('搜索项目').fill('无结果-XYZ')
    await page.getByText('没有匹配的项目').waitFor()
    await page.getByLabel('搜索项目').clear()
    await page.locator('.project-entry').first().click()
    await page.locator('.project-tabs').waitFor()
    await page.locator('.project-tabs button').filter({ hasText: '任务' }).click()
    assert.equal(await button('选择工程并执行').count(), 0)
    assert.equal(await button('停用项目能力').count(), 0)
    await button('发起任务对话').first().click()
    await page.getByLabel('对话消息').fill('/')
    await page.locator('.suggest-list button').getByText('真机核验').waitFor()
    checks.push(...(await audit('skill menu')))
    assert.equal(await page.locator('.suggest-list button').count(), 1)
    await page.getByRole('link', { name: '我的任务', exact: true }).click()
    await page.locator('.personal-list button').first().waitFor()
    assert.equal(await page.locator('.personal-list button').count(), 1)
  }
  assert.deepEqual(checks, [], 'accessibility violations')
  console.log('PASS desktop interactions only; WorkBuddy visual comparison required separately')
} catch (e) {
  await shot('error')
  throw e
} finally {
  await page.goto('http://localhost:5185/#/projects').catch(() => {})
  await button('退出账号')
    .click({ timeout: 2000 })
    .catch(() => {})
  await page.waitForTimeout(250)
  await browser.close()
  await server.close()
  if (testerId) {
    await pool.query('DELETE FROM team_sessions WHERE member=?', [testerId])
    await pool.query('DELETE FROM team_accounts WHERE id=?', [testerId])
  }
  if (id) {
    const [p] = await pool.query('SELECT id FROM team_projects WHERE owner=?', [id])
    for (const project of p) {
      const [files] = await pool.query('SELECT id FROM team_files WHERE project=?', [project.id])
      for (const file of files)
        if (/^[a-f0-9-]{36}$/.test(file.id))
          rmSync(join(import.meta.dirname, '../../../oh_server_ma/.data/work-files', file.id), {
            force: true,
          })
      for (const t of ['team_members', 'team_events', 'team_runs', 'team_files'])
        await pool.query('DELETE FROM ' + t + ' WHERE project=?', [project.id])
      await pool.query('DELETE FROM team_projects WHERE id=?', [project.id])
    }
    await pool.query('DELETE FROM team_sessions WHERE member=?', [id])
    await pool.query('DELETE FROM team_accounts WHERE id=?', [id])
  }
  if (sample) rmSync(sample, { recursive: true, force: true })
  await pool.end()
}
