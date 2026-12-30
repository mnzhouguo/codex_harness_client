import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { config } from '../../src/core/client_config'
import { verifyMeeting } from './support/meeting'

type Fixture = { project: string; users: { name: string; password: string }[] }
const title = '项目交流联合验收'
test.skip(process.env.ROOM_LIVE !== '1', '需要本机团队服务和 MySQL')
test('项目交流双端实时性与历史定位', async () => {
  const root = mkdtempSync(join(tmpdir(), 'room-live-'))
  const apps: ElectronApplication[] = []
  const fixture = spawn(process.execPath, ['--import', 'tsx', 'scripts/project-room.test.ts', '--desktop'], {
    cwd: resolve('../../oh_server_ma'),
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  })
  const exited = once(fixture, 'exit')
  try {
    const [data] = (await once(fixture, 'message', { signal: AbortSignal.timeout(30000) })) as [Fixture]
    writeFileSync(
      join(root, 'client.config.json'),
      JSON.stringify({ ...config, team: { ...config.team, baseUrl: process.env.TEST_TEAM_URL || 'http://127.0.0.1:3780' } }),
    )
    async function start(index: number) {
      const dir = join(root, String(index))
      const app = await _electron.launch({
        args: ['.', '--user-data-dir=' + join(dir, 'profile'), '--force-renderer-accessibility',
          ...(process.env.MEETING_LIVE ? ['--use-fake-device-for-media-stream','--mute-audio'] : [])],
        env: { ...process.env, PC_CLIENT_STORE_ROOT: dir, PC_CLIENT_CONFIG_DIR: root },
      })
      apps.push(app)
      const page = await app.firstWindow()
      page.setDefaultTimeout(15000)
      await page.getByRole('button', { name: '登录', exact: true }).waitFor()
      await page.evaluate(
        (user) => window.api.workRequest({ op: 'login', ...user }).then(() => true),
        data.users[index],
      )
      await page.getByRole('link', { name: '项目', exact: true }).click()
      await page.getByText(title, { exact: true }).click()
      await expect(page.getByText('动态', { exact: true }).locator('..')).toHaveAttribute('aria-current', 'page')
      await page.getByRole('button', { name: '沟通', exact: true }).click()
      await page.getByText('还没有消息，和项目成员打个招呼吧').waitFor()
      await expect(page.getByText('正在重连…')).toHaveCount(0)
      await page.evaluate((i) => {
        document.title = '交流验收 ' + (i ? '接收端' : '发送端')
      }, index)
      return page
    }
    const a = await start(0)
    const b = await start(1)
    if (process.env.MEETING_LIVE) return await verifyMeeting(apps, a, b, root)
    const roster = a.getByRole('complementary', { name: '群成员' })
    await expect(roster.getByText('群主')).toBeVisible()
    await expect(roster.getByText('群成员 · 2')).toBeVisible()
    await roster.getByRole('button', { name: '群看板' }).click()
    await expect(roster.getByText('任务已完成 0 / 1')).toBeVisible()
    const input = (page: Page) => page.getByLabel('项目消息输入框')
    const options = a.getByRole('listbox', { name: '选择提及成员' })
    await input(a).pressSequentially('hi @')
    await expect(options.getByRole('option')).toHaveCount(2)
    await expect(options.getByRole('option').first()).toContainText('所有人')
    await input(a).press('ArrowDown')
    await input(a).press('Enter')
    await expect(input(a)).toHaveValue('hi @' + data.users[1].name + ' ')
    await input(a).fill('')
    await a.getByTitle('提及成员').click()
    await options.getByRole('option').filter({ hasText: data.users[1].name }).click()
    await expect(input(a)).toHaveValue('@' + data.users[1].name + ' ')
    await input(a).fill('')
    await a.evaluate(() => {
      document.addEventListener(
        'keydown',
        (e) => {
          if (e.key === 'Enter') document.body.dataset.sent = String(Date.now())
        },
        true,
      )
    })
    await b.evaluate(() => {
      const log = document.querySelector('.room-log')!
      new MutationObserver((records) => {
        for (const r of records)
          for (const row of r.addedNodes) {
            if (!(row instanceof HTMLElement) || !row.dataset.id) continue
            row.dataset.received = String(Date.now())
          }
      }).observe(log, { childList: true })
    })
    const latency: number[] = []
    for (let i = 0; i < 31; i++) {
      const body = '同步确认 ' + i
      await input(a).fill(body)
      await input(a).press('Enter')
      const sent = await a.evaluate(() => Number(document.body.dataset.sent))
      const received = await b
        .getByText(body, { exact: true })
        .evaluate((el) => Number(el.closest<HTMLElement>('[data-id]')?.dataset.received))
      if (i) latency.push(received - sent)
    }
    latency.sort((x, y) => x - y)
    console.log(
      '回车到对端 DOM (ms)',
      JSON.stringify({ samples: latency.length, p50: latency[14], p95: latency[28], max: latency[29] }),
    )
    await input(b).fill('回复验收')
    await input(b).press('Enter')
    await expect(a.getByText('回复验收', { exact: true })).toBeVisible()
    const log = b.locator('.room-log')
    await log.evaluate((el) => {
      el.scrollTop = 0
    })
    await expect.poll(() => log.evaluate((el) => el.scrollTop)).toBe(0)
    const scope = await a.evaluate(async () => {
      const s = await window.api.getState()
      return JSON.stringify([s.cloudBaseUrl, s.cloudWorkspaceId, s.work.me])
    })
    await b.evaluate(() => {
      const metrics = { gap: 0, frames: 0 }
      let last = performance.now()
      const frame = () => {
        const now = performance.now()
        metrics.gap = Math.max(metrics.gap, Math.round(now - last))
        metrics.frames++
        last = now
        if (document.querySelectorAll('[data-id]').length < 132) requestAnimationFrame(frame)
        document.body.dataset.frames = JSON.stringify(metrics)
      }
      requestAnimationFrame(frame)
    })
    const started = Date.now()
    const published = await a.evaluate(
      async ({ scope, project }) => {
        for (let i = 0; i < 100; i += 5)
          await Promise.all(
            Array.from({ length: 5 }, (_, j) =>
              window.api.workRequest({
                op: 'room_send',
                scope,
                project,
                nonce: crypto.randomUUID(),
                body: '批量消息 ' + (i + j),
              }),
            ),
          )
        return Date.now()
      },
      { scope, project: data.project },
    )
    const rows = log.locator('[data-id]')
    await expect(rows).toHaveCount(132, { timeout: 15000 })
    const metrics = await rows.evaluateAll((all) => ({
      unique: new Set(all.map((el) => el.getAttribute('data-id'))).size,
      bodies: new Set(all.map((el) => el.querySelector('.room-bubble')?.textContent)).size,
      ordered: all.every(
        (el, i) => !i || Number(el.getAttribute('data-id')) > Number(all[i - 1].getAttribute('data-id')),
      ),
      first: Math.min(...all.slice(32).map((el) => Number(el.getAttribute('data-received')))),
      batches: new Set(all.slice(32).map((el) => el.getAttribute('data-received'))).size,
      frames: document.body.dataset.frames,
      end: Math.max(...all.map((el) => Number(el.getAttribute('data-received')))),
    }))
    console.log(
      '突发100条 (ms)',
      JSON.stringify({
        publish: published - started,
        first: metrics.first - started,
        batches: metrics.batches,
        frames: metrics.frames,
        total: metrics.end - started,
        tail: metrics.end - published,
      }),
    )
    expect(metrics).toMatchObject({ unique: 132, bodies: 132, ordered: true })
    expect(await log.evaluate((el) => el.scrollTop)).toBe(0)
    await b.getByRole('button', { name: /条新消息/ }).click()
    await expect(log.locator('.room-bubble').last()).toBeInViewport()
    await expect(log.locator('[data-id]')).toHaveCount(50)
    await b.getByText('加载更早的消息').click()
    await expect(log.locator('[data-id]')).toHaveCount(100)
    await input(a).fill('请确认今日的联调时间。')
    await input(a).press('Enter')
    await input(b).fill('下午三点可以，我会带上验收记录。')
    await input(b).press('Enter')
    await expect(a.getByText('下午三点可以，我会带上验收记录。')).toBeVisible()
    await b.getByText('动态', { exact: true }).click()
    await roster.getByRole('button', { name: '提及 ' + data.users[1].name, exact: true }).click()
    await input(a).press('Shift+Enter')
    await input(a).pressSequentially('Meeting 15:00')
    await expect(input(a)).toHaveValue('@' + data.users[1].name + ' \nMeeting 15:00')
    await input(a).press('Enter')
    const badge = b.getByRole('link', { name: '项目', exact: true }).locator('.project-alert')
    await expect(badge).toBeVisible()
    await b.getByRole('button', { name: /沟通.*@我/ }).click()
    await expect(badge).toHaveCount(0)
    const mention = b.locator('.room-bubble').filter({ hasText: 'Meeting 15:00' })
    await expect(mention).toBeInViewport()
    await mention.hover()
    await mention.locator('xpath=ancestor::*[contains(@class,"room-row")]').getByTitle('引用回复').click()
    await input(b).fill('收到会议时间')
    await input(b).press('Enter')
    await expect(a.locator('.room-quote').filter({ hasText: 'Meeting 15:00' })).toBeVisible()
    const reply = b.locator('.room-row').filter({ hasText: '收到会议时间' })
    await reply.hover()
    await reply.getByTitle('撤回').click()
    await expect(a.getByText('收到会议时间')).toHaveCount(0)
    await expect(a.getByText(/撤回了一条消息/)).toBeVisible()
    const folder = join(root, 'downloads')
    await b.getByRole('button', { name: '项目配置' }).click()
    await b.getByRole('button', { name: '对话的文件存储目录', exact: true }).click()
    await b.getByLabel('对话的文件存储目录', { exact: true }).fill(folder)
    await b.getByRole('button', { name: '保存目录' }).click()
    await b.getByText('已保存到本机', { exact: true }).waitFor()
    await b.getByLabel('关闭项目工作空间').click()
    const buffer = Buffer.from('项目交流文件一致性验证')
    await a
      .locator('.room-compose input[type=file]')
      .setInputFiles({ name: '确认单.txt', mimeType: 'text/plain', buffer })
    await a.getByRole('button', { name: '发送', exact: true }).click()
    await b.getByTitle('下载附件').click()
    await b.getByText('已保存到 ' + join(folder, '确认单.txt'), { exact: true }).waitFor()
    expect(readFileSync(join(folder, '确认单.txt'))).toEqual(buffer)
    const choose = async (kind: string, ...names: string[]) => {
      await a.getByTitle('引用' + kind, { exact: true }).click()
      const dialog = a.getByRole('dialog', { name: '选择' + kind })
      for (const name of names) {
        await dialog.getByLabel('搜索' + kind).fill(name)
        await dialog.getByRole('checkbox').check()
      }
      await expect(dialog.getByText('已选 ' + names.length + ' 项')).toBeVisible()
      await dialog.getByRole('button', { name: '插入' }).click()
      await expect(input(a)).toBeFocused()
    }
    await input(a).fill('请确认 ')
    await choose('计划', '交付计划')
    await choose('任务', '接口联调')
    await a.getByTitle('引用文档', { exact: true }).click()
    const files = a.getByRole('dialog', { name: '选择文档' })
    const folderRow = files.getByRole('button', { name: '交付资料' })
    await expect(folderRow).toHaveAttribute('aria-expanded', 'true')
    await folderRow.locator('..').getByRole('checkbox').check()
    await folderRow.click()
    await expect(folderRow).toHaveAttribute('aria-expanded', 'false')
    await files.getByRole('checkbox').check()
    await files.getByLabel('搜索文档').fill('交付资料')
    await expect(folderRow).toHaveAttribute('aria-expanded', 'true')
    await expect(files.getByRole('checkbox')).toBeChecked()
    await expect(files.getByText('已选 2 项')).toBeVisible()
    await files.getByRole('button', { name: '插入' }).click()
    await expect(input(a)).toBeFocused()
    await expect(input(a)).toHaveValue('请确认 交付计划 接口联调 交付说明.md 交付说明.md ')
    await a.getByText('动态', { exact: true }).click()
    await a.locator('.project-tabs button').filter({ hasText: '沟通' }).click()
    await expect(input(a)).toHaveValue('请确认 交付计划 接口联调 交付说明.md 交付说明.md ')
    await input(a).press('Enter')
    const linked = b.locator('.room-bubble').filter({ hasText: '请确认 交付计划' })
    await expect(linked.locator('.room-link')).toHaveCount(4)
    await input(b).fill('稍后回复')
    for (const [kind, name] of [['计划', '交付计划'], ['任务', '接口联调']]) {
      await linked.getByRole('button', { name: '查看' + kind + ' ' + name }).click()
      const dialog = kind === '任务' ? b.getByRole('complementary', { name: '任务详情' }) : b.getByRole('dialog')
      if (kind === '任务') await expect(dialog.getByRole('heading', { name })).toBeVisible()
      else await expect(dialog.locator('input[name=title]')).toHaveValue(name)
      await dialog.getByRole('button', { name: '关闭', exact: true }).click()
      await expect(linked).toBeInViewport()
    }
    const docs = linked.getByRole('button', { name: '查看文档 交付说明.md' })
    for (const [i, heading] of ['引用文档验收正文', '同名文件'].entries()) {
      await docs.nth(i).click()
      await expect(b.getByText(heading, { exact: true }).first()).toBeVisible()
      await b.getByRole('button', { name: '返回沟通' }).click()
      await expect(linked).toBeInViewport()
    }
    await expect(input(b)).toHaveValue('稍后回复')
    await b.getByText('动态', { exact: true }).click()
    await input(a).pressSequentially('@All')
    await expect(options.getByRole('option')).toHaveCount(1)
    await input(a).press('Enter')
    await expect(input(a)).toHaveValue('@所有人 ')
    await input(a).pressSequentially('Standup')
    await input(a).press('Enter')
    await expect(badge).toBeVisible()
    await b.getByRole('button', { name: /沟通.*@我/ }).click()
    await expect(b.locator('.room-bubble .room-all')).toHaveText('@所有人')
    await expect(b.locator('.room-bubble .room-all')).toBeInViewport()
    await expect(badge).toHaveCount(0)
    await expect(input(b)).toHaveValue('稍后回复')
    if (process.env.ROOM_INSPECT) {
      console.log('桌面检查就绪')
      await expect.poll(() => existsSync(process.env.ROOM_INSPECT!), { timeout: 150000 }).toBe(true)
    }
  } finally {
    await Promise.allSettled(apps.map((app) => app.close()))
    if (fixture.connected) fixture.disconnect()
    const [code] = await exited
    expect(code).toBe(0)
    rmSync(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 300 })
  }
})
