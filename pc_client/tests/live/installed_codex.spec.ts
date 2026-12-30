import { expect, test } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { installedCodex } from '../../src/main/runtime/installed_codex'
import { launchLiveApp, sendTask, waitTurnDone } from './support/launch'

test('本机 Codex 默认、按对话切换和恢复模型，切回自编译后保留原内核', async () => {
  test.setTimeout(780000)
  test.skip(!await installedCodex().catch(() => ''), '未安装 Codex')
  const live = await launchLiveApp({})
  const { page } = live
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  try {
    const picker = page.getByTitle('选择具体模型').locator('span').first()
    const model = await picker.innerText()
    await page.getByLabel('对话消息').fill('保留草稿')
    await page.getByTitle('设置').click()
    await button('高级设置').click()
    await button('本机 Codex').click()
    await button('保存并加载').click()
    await expect(page.getByText('已保存', { exact: true })).toBeVisible({ timeout: 30000 })
    await button('关闭').click()
    await expect(page.getByLabel('对话消息')).toHaveValue('保留草稿')
    const label = button('本机 Codex 模型')
    await expect(label).toHaveAttribute('title', /默认模型 .+/, { timeout: 15000 })
    const displayedModel = label.locator('span').first()
    const defaultModel = await displayedModel.innerText()
    await expect(page.getByTitle('选择具体模型')).toHaveCount(0)
    expect(existsSync(join(live.storeRoot, 'test-codex-home', 'config.toml'))).toBe(false)
    await sendTask(page, '只回复两个字：收到。不要读写文件或调用工具。')
    await waitTurnDone(page)
    const lines = readFileSync(live.wireLog, 'utf8').trim().split(/\r?\n/)
    const outgoing = lines.filter(line => line.startsWith('>> ')).map(line => JSON.parse(line.slice(3)))
    const incoming = lines.filter(line => line.startsWith('<< ')).map(line => JSON.parse(line.slice(3)))
    expect(outgoing.some(r => r.method === 'config/read')).toBe(true)
    expect(outgoing.some(r => r.method?.startsWith('config/') && r.method !== 'config/read')).toBe(false)
    expect(incoming.some(r => r.result?.config)).toBe(false)
    const requests = outgoing.filter(r => ['thread/start', 'turn/start'].includes(r.method))
    expect(requests.map(r => r.method)).toEqual(['thread/start', 'turn/start'])
    for (const { params } of requests) {
      expect(params).not.toHaveProperty('model')
      expect(params).not.toHaveProperty('modelProvider')
    }
    expect(existsSync(join(live.storeRoot, 'test-codex-home', 'config.toml'))).toBe(false)
    await expect(page.locator('.answer')).toContainText('收到')
    const response = incoming.find(r => r.result?.thread && r.id === requests[0].id)
    const routed = incoming.reverse().find(r => r.method === 'model/rerouted' && r.params.threadId === response.result.thread.id)
    const actual = routed?.params.toModel ?? response.result.model
    expect(actual).toBeTruthy()
    await expect(displayedModel).toHaveText(actual)
    await label.click()
    const menu = page.locator('.model-menu')
    const follow = button('跟随本机默认')
    await expect(follow).toHaveAttribute('aria-pressed', 'true')
    await expect(menu.locator('button').nth(1)).toBeVisible({ timeout: 15000 })
    const alternative = (await menu.locator('button > span:first-child').allTextContents()).slice(1).find(m => m !== actual && m !== defaultModel)
    if (alternative) {
      await button(alternative).click()
      await expect(displayedModel).toHaveText(alternative)
      await sendTask(page, '只回复两个字：切换。不要读写文件或调用工具。')
      await expect(label).toBeDisabled()
      await waitTurnDone(page)
      await expect(page.locator('.answer').last()).toContainText('切换')
      await expect(displayedModel).toHaveText(alternative)
      await expect(label).toHaveAttribute('title', /当前对话模型/)
      await label.click()
      await expect(button(alternative)).toHaveAttribute('aria-pressed', 'true')
      await follow.click()
      await expect(displayedModel).toHaveText(defaultModel)
      await sendTask(page, '只回复两个字：恢复。不要读写文件或调用工具。')
      await waitTurnDone(page)
      await expect(page.locator('.answer').last()).toContainText('恢复')
      await expect(displayedModel).toHaveText(defaultModel)
      await expect(label).toHaveAttribute('title', /当前对话模型/)
      const sent = readFileSync(live.wireLog, 'utf8').trim().split(/\r?\n/)
        .filter(line => line.startsWith('>> ')).map(line => JSON.parse(line.slice(3)))
      const threadId = response.result.thread.id
      const resumed = sent.filter(r => ['thread/start', 'thread/resume', 'turn/start'].includes(r.method)).slice(2)
      expect(resumed).toMatchObject([
        { method: 'thread/resume', params: { threadId, model: alternative } },
        { method: 'turn/start', params: { threadId, model: alternative } },
        { method: 'thread/resume', params: { threadId, model: defaultModel } },
        { method: 'turn/start', params: { threadId, model: defaultModel } },
      ])
      for (const r of resumed) expect(r.params).not.toHaveProperty('modelProvider')
      expect(sent.some(r => r.method?.startsWith('config/') && r.method !== 'config/read')).toBe(false)
    } else {
      await label.click()
    }
    await page.getByTitle('设置').click()
    await button('高级设置').click()
    await button('自编译').click()
    await button('保存').click()
    await expect(page.getByText('已保存', { exact: true })).toBeVisible()
    await button('关闭').click()
    await expect(displayedModel).toHaveText(alternative ? defaultModel : actual)
    await button('新建对话').click()
    await expect(label).toHaveCount(0)
    await expect(picker).toHaveText(model)
  } finally {
    await live.close()
  }
})
