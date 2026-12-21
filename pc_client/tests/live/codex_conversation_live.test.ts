import { expect, test } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import { launchLiveApp, sendTask, waitTurnDone } from './support/launch'

test('真实 Codex 能在窗口里完成一次对话', async () => {
  const live = await launchLiveApp({})
  try {
    await sendTask(live.page, '只回复两个字：你好。不要读写文件。')
    await waitTurnDone(live.page)
    await expect(live.page.locator('.answer')).toContainText('你好')
    expect(existsSync(live.wireLog)).toBeTruthy()
    const wire = readFileSync(live.wireLog, 'utf8')
    expect(wire).toContain('thread/start')
    expect(wire).not.toContain('developerInstructions')
  } finally {
    await live.app.close()
  }
})
