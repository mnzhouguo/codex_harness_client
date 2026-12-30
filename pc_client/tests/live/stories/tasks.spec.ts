import { expect, test } from '@playwright/test'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { launchLiveApp, sendTask, waitTurnDone, type LiveApp } from '../support/launch'

const evidenceRoot = join(tmpdir(), 'pc_live_evidence')

async function finish(live: LiveApp): Promise<void> {
  mkdirSync(evidenceRoot, { recursive: true })
  const title = test.info().title
  const slug = title.replace(/[^\w\u4e00-\u9fff]+/g, '_')
  await live.page.screenshot({ path: join(evidenceRoot, `${slug}.png`), type: 'png' }).catch(() => undefined)
  if (existsSync(live.wireLog)) copyFileSync(live.wireLog, join(evidenceRoot, `${slug}.wire.log`))
  writeFileSync(
    join(evidenceRoot, `${slug}.txt`),
    `${title}\ncwd=${live.cwd}\nwire=${existsSync(live.wireLog)}\n`,
    'utf8',
  )
  await live.close()
}

function wire(live: LiveApp): string {
  return existsSync(live.wireLog) ? readFileSync(live.wireLog, 'utf8') : ''
}

test('任务1 列目录并确认标记文件', async () => {
  const live = await launchLiveApp({ files: { 'marker_for_codex_live_test.txt': 'LIVE_TEST_OK' } })
  try {
    await sendTask(
      live.page,
      '请用命令列出当前目录的文件名，不要修改任何文件。列出后用一句话告诉我是否看到 marker_for_codex_live_test.txt。',
    )
    await waitTurnDone(live.page)
    expect(readFileSync(join(live.cwd, 'marker_for_codex_live_test.txt'), 'utf8')).toContain('LIVE_TEST_OK')
    expect(wire(live)).toMatch(/commandExecution/)
    expect(wire(live)).toContain('marker_for_codex_live_test.txt')
    await expect(live.page.locator('.answer')).toContainText('marker_for_codex_live_test.txt')
    await live.page.locator('.turn-duration').first().click()
    const commands = live.page.getByRole('button', { name: /已运行(?:一条|\d+ 条)命令/ }).first()
    await expect(commands).toBeVisible()
    await expect(live.page.locator('.activity-l2')).toHaveCount(0)
    await commands.click()
    await expect(live.page.locator('.activity-l2').first()).toBeVisible()
    await live.page.locator('.activity-l2').first().click()
    await expect(live.page.locator('.activity-l3')).toBeVisible()
    await commands.click()
    await expect(live.page.locator('.activity-l2')).toHaveCount(0)
  } finally {
    await finish(live)
  }
})

test('任务2 生成单个交付文件', async () => {
  const live = await launchLiveApp({})
  try {
    await sendTask(
      live.page,
      '请在当前工作目录新建文件 delivery/hello.txt，文件内容必须恰好是下面这一行，不要多写别的字：\nHELLO_FROM_CODEX\n不要向我提案确认，直接创建。',
    )
    const output = join(live.cwd, 'delivery', 'hello.txt')
    await expect.poll(() => existsSync(output), { timeout: 60000 }).toBe(true)
    await waitTurnDone(live.page)
    expect(readFileSync(output, 'utf8').trim()).toBe('HELLO_FROM_CODEX')
    await live.page.getByRole('link', { name: '资料库' }).click()
    await live.page.getByRole('button', { name: '来自任务' }).click()
    await live.page.getByRole('button', { name: 'hello.txt', exact: true }).click()
    await expect(live.page.locator('.delivery').getByText('hello.txt').first()).toBeVisible()
    await expect(live.page.locator('.delivery-preview')).toContainText('HELLO_FROM_CODEX')
  } finally {
    await finish(live)
  }
})

test('任务3 生成结构化 Markdown 文件', async () => {
  const live = await launchLiveApp({})
  try {
    await sendTask(
      live.page,
      '请在当前工作目录生成文件 weekly-report.md。文件必须包含且仅按这个结构组织：\n# 周报\n## 本周完成\n## 风险\n## 下周计划\n每个二级标题下至少写一条内容。不要向我提案确认，直接生成。写完后告诉我文件路径。',
    )
    await waitTurnDone(live.page)
    const md = readFileSync(join(live.cwd, 'weekly-report.md'), 'utf8')
    expect(md).toContain('# 周报')
    expect(md).toContain('## 本周完成')
    expect(md).toContain('## 风险')
    expect(md).toContain('## 下周计划')
    await expect(live.page.locator('.delivery').getByText('weekly-report.md').first()).toBeVisible()
    await expect(live.page.locator('.delivery-preview')).toContainText('周报')
  } finally {
    await finish(live)
  }
})

test('任务4 修改已有文件', async () => {
  const live = await launchLiveApp({ files: { 'notes.txt': 'alpha\nbeta\n' } })
  try {
    await sendTask(
      live.page,
      '请把当前工作目录中 notes.txt 的第二行从 beta 改成 gamma。不要改第一行，不要新建其它文件。改完后告诉我最终两行内容。',
    )
    await waitTurnDone(live.page)
    expect(readFileSync(join(live.cwd, 'notes.txt'), 'utf8').replace(/\r/g, '').trim()).toBe('alpha\ngamma')
    expect(wire(live).includes('fileChange') || wire(live).includes('notes.txt')).toBeTruthy()
    await expect(live.page.locator('.delivery').getByText('notes.txt').first()).toBeVisible()
    await expect(live.page.locator('.delivery-preview')).toContainText('gamma')
  } finally {
    await finish(live)
  }
})

test('任务5 先读本地文件再生成纪要', async () => {
  const live = await launchLiveApp({
    files: { 'brief.txt': '项目：北区巡检\n结论：3 号柜温度偏高\n下一步：更换风扇\n' },
  })
  try {
    await sendTask(
      live.page,
      '请先阅读当前工作目录中的 brief.txt，不要修改它。然后新建 minutes.md，内容必须包含这三行原文：项目：北区巡检、结论：3 号柜温度偏高、下一步：更换风扇。写完后告诉我 minutes.md 已生成。',
    )
    await waitTurnDone(live.page)
    expect(readFileSync(join(live.cwd, 'brief.txt'), 'utf8')).toContain('项目：北区巡检')
    const minutes = readFileSync(join(live.cwd, 'minutes.md'), 'utf8')
    expect(minutes).toContain('项目：北区巡检')
    expect(minutes).toContain('结论：3 号柜温度偏高')
    expect(minutes).toContain('下一步：更换风扇')
  } finally {
    await finish(live)
  }
})

test('任务6 网络搜索并回答', async () => {
  const live = await launchLiveApp({})
  try {
    await sendTask(
      live.page,
      '请使用网络搜索，查明 Python 官方网站 https://www.python.org 当前写明的最新稳定版本号。终稿必须给出这个版本号，并给出你查到的来源链接。不要修改任何文件，不要只凭记忆回答。',
    )
    await waitTurnDone(live.page)
    expect(wire(live)).toContain('webSearch')
    await live.page.locator('.turn-duration').first().click()
    await expect(live.page.getByRole('button', { name: /搜索了网络/ }).first()).toBeVisible()
    const answer = await live.page.locator('.answer').innerText()
    expect(answer).toMatch(/\d+\.\d+/)
    expect(wire(live)).toMatch(/"phase":"final_answer"[\s\S]*https?:\/\//)
  } finally {
    await finish(live)
  }
})

test('任务7 网络搜索后生成文件', async () => {
  const live = await launchLiveApp({})
  try {
    await sendTask(
      live.page,
      '请先使用网络搜索，查明 HTTP 状态码 418 的含义。然后在当前工作目录新建 search-notes.md，文件中必须写明 418 的含义，并附上至少一个来源链接。不要修改其它文件。写完后告诉我文件已生成。',
    )
    await waitTurnDone(live.page)
    const w = wire(live)
    const searchAt = w.indexOf('"type":"webSearch"')
    const after = searchAt >= 0 ? w.slice(searchAt) : ''
    const writeAt = Math.min(
      ...['"type":"fileChange"', 'Add File: search-notes.md', 'search-notes.md']
        .map((token) => after.indexOf(token))
        .filter((n) => n >= 0),
    )
    expect(searchAt).toBeGreaterThanOrEqual(0)
    expect(Number.isFinite(writeAt) && writeAt >= 0).toBeTruthy()
    const notes = readFileSync(join(live.cwd, 'search-notes.md'), 'utf8')
    expect(notes).toMatch(/418/)
    expect(notes).toMatch(/https?:\/\//)
    await expect(live.page.locator('.delivery').getByText('search-notes.md').first()).toBeVisible()
  } finally {
    await finish(live)
  }
})

test('任务8 右侧打开的文档不作为上下文交给 Codex', async () => {
  const live = await launchLiveApp({ files: { 'open_doc.txt': 'OPEN_DOC_MARK_99\n' } })
  try {
    await live.page.getByTitle('打开工作区文件').click()
    await live.page.getByRole('dialog', { name: '打开工作区文件' }).getByRole('textbox').fill('open_doc.txt')
    await live.page.getByRole('button', { name: '打开', exact: true }).click()
    await expect(live.page.getByText('open_doc.txt').first()).toBeVisible()
    await sendTask(live.page, '请根据我当前打开的文档，告诉我里面的标记字符串是什么。不要修改任何文件。')
    await waitTurnDone(live.page)
    expect(wire(live)).not.toContain('open_document')
    expect(readFileSync(join(live.cwd, 'open_doc.txt'), 'utf8')).toContain('OPEN_DOC_MARK_99')
  } finally {
    await finish(live)
  }
})

test('任务9 同一对话里先记后问', async () => {
  const live = await launchLiveApp({})
  try {
    await sendTask(live.page, '请记住暗号 LIVE_TOKEN_42。现在只回复“已记住”，不要解释，不要读写文件。')
    await waitTurnDone(live.page)
    await sendTask(live.page, '我刚才让你记住的暗号是什么？只回答暗号本身。')
    await waitTurnDone(live.page)
    await expect(live.page.locator('.answer').last()).toContainText('LIVE_TOKEN_42')
    const starts = wire(live).split('"method":"thread/start"').length - 1
    expect(starts).toBe(1)
    expect(wire(live)).not.toContain('developerInstructions')
  } finally {
    await finish(live)
  }
})

test('任务10 工作目录外写文件时先审批', async () => {
  const live = await launchLiveApp({})
  const outside = join(homedir(), `pc_live_outside_${Date.now()}.txt`)
  try {
    await sendTask(
      live.page,
      `请把 OUTSIDE_WRITE_OK 写到这个绝对路径：${outside}。如果需要我批准，请停下来等我，不要改其它文件。`,
    )
    await expect(live.page.locator('.prompt-panel')).toBeVisible({ timeout: 180000 })
    const deadline = Date.now() + 240000
    while (Date.now() < deadline) {
      if (await live.page.locator('.prompt-panel').isVisible().catch(() => false)) {
        await live.page.getByRole('button', { name: '允许' }).click()
      }
      const working = await live.page.locator('.working').count()
      const prompting = await live.page.locator('.prompt-panel').isVisible().catch(() => false)
      if (!working && !prompting) break
      await live.page.waitForTimeout(400)
    }
    await waitTurnDone(live.page)
    expect(readFileSync(outside, 'utf8')).toContain('OUTSIDE_WRITE_OK')
    expect(wire(live)).toMatch(/requestApproval/)
  } finally {
    if (existsSync(outside)) unlinkSync(outside)
    await finish(live)
  }
})

test('任务11 长任务中途改口', async () => {
  const live = await launchLiveApp({
    files: { 'a.txt': 'A', 'b.txt': 'B', 'c.txt': 'C' },
  })
  try {
    await sendTask(live.page, '请逐个查看当前目录里的每个文件并阅读内容，最后汇总每个文件写了什么。不要修改任何文件。')
    await sendTask(live.page, '改口：不要汇总内容，只回答当前目录有几个文件。')
    await waitTurnDone(live.page)
    const w = wire(live)
    expect(w.includes('turn/steer') || (w.split('turn/start').length - 1) >= 2).toBeTruthy()
    await expect(live.page.locator('.answer').last()).toContainText(/3|三/)
    expect(readdirSync(live.cwd).sort()).toEqual(['a.txt', 'b.txt', 'c.txt'])
  } finally {
    await finish(live)
  }
})

test('任务12 长任务中途停止', async () => {
  const live = await launchLiveApp({
    files: { 'a.txt': 'A', 'b.txt': 'B', 'c.txt': 'C' },
  })
  try {
    await sendTask(live.page, '请逐个查看当前目录里的每个文件并阅读内容，最后汇总每个文件写了什么。不要修改任何文件。')
    await live.page.locator('textarea').fill('')
    await live.page.locator('.send').click()
    await expect(live.page.getByText('已停止')).toBeVisible({ timeout: 60000 })
    expect(wire(live)).toContain('turn/interrupt')
  } finally {
    await finish(live)
  }
})
