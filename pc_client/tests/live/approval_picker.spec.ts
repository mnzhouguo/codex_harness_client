import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { launchLiveApp, sendTask, waitTurnDone } from './support/launch'

test('审批选择在输入框就地完成，创建和恢复对话使用选定的审查方式', async () => {
  const live = await launchLiveApp({})
  const { page } = live
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const option = (name: string) => page.getByRole('menuitemradio', { name })
  try {
    await button('审批方式，请求批准').click()
    await expect(option('请求批准')).toBeChecked()
    await expect(page.getByText('应如何批准 ChatGPT 操作？')).toBeVisible()
    await expect(page.locator('.approval-menu small')).toHaveText([
      '编辑外部文件和使用互联网时始终询问',
      '仅对检测到的风险操作请求批准',
      '可不受限制地访问互联网和你电脑上的任何文件',
    ])
    await option('完全访问权限').click()
    await button('取消').click()
    await button('审批方式，请求批准').click()
    await option('帮我批准').click()
    await expect(button('审批方式，帮我批准')).toBeVisible()
    await expect(page.locator('.runtime-info')).toHaveCount(0)
    for (const [thread, reviewer] of [['thread/start', 'auto_review'], ['thread/resume', 'user']]) {
      if (reviewer === 'user') {
        await button('审批方式，帮我批准').click()
        await option('请求批准').click()
        await expect(button('审批方式，请求批准')).toBeVisible()
      }
      await sendTask(page, '只回复收到，不调用任何工具。')
      await waitTurnDone(page)
      const wire = readFileSync(live.wireLog, 'utf8').trim().split('\n').map(line => JSON.parse(line.slice(3))).reverse()
      const bind = wire.find(m => m.method === thread)
      expect(bind.params.approvalsReviewer).toBe(reviewer)
      const turn = wire.findIndex(m => m.method === 'turn/start')
      expect(wire[turn].params).toMatchObject({
        approvalsReviewer: reviewer, approvalPolicy: 'on-request',
        sandboxPolicy: { type: 'workspaceWrite', networkAccess: false },
      })
      // 已加载的线程在 resume 时返回上一轮配置，本轮覆盖值由 settings/updated 通知确认。
      const effective = thread === 'thread/start'
        ? wire.find(m => m.id === bind.id && m.result)?.result
        : wire.slice(0, turn).find(m => m.method === 'thread/settings/updated')?.params.threadSettings
      expect(effective?.approvalsReviewer).toBe(reviewer)
      expect(effective?.approvalPolicy).toBe('on-request')
      expect((effective?.sandboxPolicy ?? effective?.sandbox)?.type).toBe('workspaceWrite')
    }
  } finally {
    await live.close()
  }
})
